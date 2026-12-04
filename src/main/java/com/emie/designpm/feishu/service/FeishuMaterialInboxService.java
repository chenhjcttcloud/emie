package com.emie.designpm.feishu.service;

import com.emie.designpm.admin.repository.UserRepository;
import com.emie.designpm.entity.FeishuMaterialInbox;
import com.emie.designpm.feishu.repository.FeishuMaterialInboxRepository;
import com.fasterxml.jackson.core.JsonProcessingException;
import com.fasterxml.jackson.databind.ObjectMapper;
import java.time.LocalDateTime;
import java.util.ArrayList;
import java.util.List;
import java.util.Objects;
import java.util.UUID;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.dao.DataIntegrityViolationException;
import org.springframework.data.domain.PageRequest;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Service;
import org.springframework.transaction.PlatformTransactionManager;
import org.springframework.transaction.TransactionDefinition;
import org.springframework.transaction.support.TransactionTemplate;

@Service
public class FeishuMaterialInboxService {
    private static final Logger log = LoggerFactory.getLogger(FeishuMaterialInboxService.class);
    private final FeishuMaterialInboxRepository inbox;
    private final FeishuMaterialPublisher publisher;
    private final FeishuMaterialGateway gateway;
    private final ObjectMapper json;
    private final TransactionTemplate transactions;
    private final UserRepository users;

    @Value("${app.feishu.material-inbox.enabled:false}")
    private boolean enabled;

    @Value("${app.feishu.material-inbox.worker-enabled:true}")
    private boolean workerEnabled;

    @Value("${app.feishu.material-inbox.reply-enabled:false}")
    private boolean replyEnabled;

    @Value("${app.feishu.material-inbox.site-url:}")
    private String siteUrl;

    @Value("${app.feishu.material-inbox.photo-batch-window-seconds:8}")
    private int photoBatchWindowSeconds;

    public FeishuMaterialInboxService(
            FeishuMaterialInboxRepository inbox,
            FeishuMaterialPublisher publisher,
            FeishuMaterialGateway gateway,
            ObjectMapper json,
            PlatformTransactionManager manager,
            UserRepository users) {
        this.inbox = inbox;
        this.publisher = publisher;
        this.gateway = gateway;
        this.json = json;
        this.users = users;
        this.transactions = new TransactionTemplate(manager);
        // Queries after waiting for the sender lock must see the preceding enqueue's commit.
        this.transactions.setIsolationLevel(TransactionDefinition.ISOLATION_READ_COMMITTED);
    }

    /** Called only after event authentication; never waits for downloads or AI. */
    public void enqueue(FeishuMaterialMessage message) {
        if (!enabled) throw new IllegalStateException("素材收件未启用");
        if (inbox.findByMessageId(message.messageId()).isPresent()) return;
        try {
            String payload = json.writeValueAsString(message);
            transactions.executeWithoutResult(tx -> {
                boolean mapped = lockSender(message.senderOpenId());
                if (inbox.findByMessageId(message.messageId()).isPresent()) return;
                FeishuMaterialInbox receipt = new FeishuMaterialInbox();
                receipt.setMessageId(message.messageId());
                receipt.setSenderOpenId(message.senderOpenId());
                receipt.setPayload(payload);
                assignPhotoBatch(receipt, message, mapped);
                inbox.saveAndFlush(receipt);
            });
        } catch (DataIntegrityViolationException duplicate) {
            // The losing enqueue transaction is rolled back before this duplicate lookup.
            if (inbox.findByMessageId(message.messageId()).isEmpty()) throw duplicate;
        } catch (JsonProcessingException invalid) {
            throw new IllegalArgumentException("消息格式不正确");
        }
    }

    private boolean lockSender(String openId) {
        if (openId == null) return false;
        // A scalar lookup avoids caching an unlocked User with stale account state.
        var userId = users.findUserIdByFeishuOpenId(openId);
        return userId.isPresent() && users.findByUserIdForUpdate(userId.get()).isPresent();
    }

    private void assignPhotoBatch(FeishuMaterialInbox receipt, FeishuMaterialMessage message, boolean mapped) {
        LocalDateTime now = LocalDateTime.now();
        var open = inbox.openPhotoBatches(message.senderOpenId(), now);
        boolean photoOnly = message.text().isBlank() && !message.imageKeys().isEmpty();
        if (!photoOnly || !mapped || photoBatchWindowSeconds <= 0) {
            // A caption/link message ends a preceding photo collection window.
            for (var value : open) value.setAvailableAt(now);
            return;
        }
        List<FeishuMaterialInbox> batch = List.of();
        if (!open.isEmpty()) {
            batch = inbox.findByBatchKeyOrderById(open.getFirst().getBatchKey());
            int count = batch.stream()
                    .map(this::readMessage)
                    .mapToInt(value -> value.imageKeys().size())
                    .sum();
            if (batch.stream().anyMatch(value -> !"pending".equals(value.getStatus()) || value.getAttempts() != 0)
                    || count + message.imageKeys().size() > 5) batch = List.of();
        }
        receipt.setBatchKey(
                batch.isEmpty()
                        ? UUID.randomUUID().toString()
                        : batch.getFirst().getBatchKey());
        LocalDateTime due = now.plusSeconds(Math.min(30, photoBatchWindowSeconds));
        receipt.setAvailableAt(due);
        batch.forEach(value -> value.setAvailableAt(due));
    }

    private FeishuMaterialMessage readMessage(FeishuMaterialInbox receipt) {
        try {
            return json.readValue(receipt.getPayload(), FeishuMaterialMessage.class);
        } catch (JsonProcessingException invalid) {
            throw new IllegalArgumentException("消息记录格式不正确");
        }
    }

    @Scheduled(fixedDelayString = "${app.feishu.material-inbox.poll-delay-ms:2000}")
    public void scheduledProcess() {
        if (workerEnabled) processPending();
    }

    /** Also usable synchronously by integration tests; no synthetic HTTP backdoor. */
    public void processPending() {
        if (!enabled) return;
        LocalDateTime now = LocalDateTime.now();
        for (FeishuMaterialInbox candidate : inbox.pending(now, now.minusMinutes(10), PageRequest.of(0, 10))) {
            processOne(candidate.getId());
        }
        if (replyEnabled) {
            for (FeishuMaterialInbox candidate : inbox.replies(LocalDateTime.now(), PageRequest.of(0, 10))) {
                reply(candidate.getId());
            }
        }
    }

    private record Claim(List<Long> ids, String token, List<FeishuMaterialMessage> messages) {}

    private Claim claim(Long id) {
        var snapshot = inbox.findById(id).orElse(null);
        if (snapshot == null) return null;
        return transactions.execute(tx -> {
            lockSender(snapshot.getSenderOpenId());
            // Lock the entire batch in ID order, without first caching unlocked entities.
            var group =
                    lockReceipts(snapshot.getBatchKey() == null ? List.of(id) : inbox.batchIds(snapshot.getBatchKey()));
            if (group.isEmpty()) return null;
            FeishuMaterialInbox receipt = group.getFirst();
            LocalDateTime now = LocalDateTime.now();
            boolean ready = "pending".equals(receipt.getStatus())
                    && !receipt.getAvailableAt().isAfter(now);
            boolean expired = "processing".equals(receipt.getStatus())
                    && receipt.getProcessingAt().isBefore(now.minusMinutes(10));
            if (!ready && !expired) return null;
            if (group.stream().anyMatch(value -> value.getAttempts() >= 3)) {
                group.forEach(value -> {
                    value.setStatus("failed");
                    value.setLastError("已达到重试上限");
                });
                return null;
            }
            if (group.stream()
                    .anyMatch(value -> !Objects.equals(value.getStatus(), receipt.getStatus())
                            || "pending".equals(value.getStatus())
                                    && value.getAvailableAt().isAfter(now))) return null;
            String token = UUID.randomUUID().toString();
            try {
                var messages = group.stream().map(this::readMessage).toList();
                for (var value : group) {
                    value.setStatus("processing");
                    value.setProcessingAt(now);
                    value.setProcessingToken(token);
                    value.setAttempts(value.getAttempts() + 1);
                }
                return new Claim(group.stream().map(FeishuMaterialInbox::getId).toList(), token, messages);
            } catch (IllegalArgumentException invalid) {
                group.forEach(value -> {
                    value.setStatus("failed");
                    value.setLastError("消息记录格式不正确");
                });
                return null;
            }
        });
    }

    private void processOne(Long id) {
        Claim claim = claim(id);
        if (claim == null) return;
        FeishuMaterialPublisher.PreparedMaterial prepared = null;
        try {
            // Network and file preparation run outside a database transaction.
            prepared = claim.messages().size() == 1
                    ? publisher.prepare(claim.messages().getFirst())
                    : publisher.prepareBatch(claim.messages());
            var material = prepared;
            Boolean published = transactions.execute(tx -> {
                lockSender(claim.messages().getFirst().senderOpenId());
                var group = lockReceipts(claim.ids());
                if (!group.stream().allMatch(value -> owns(value, claim))) return false;
                var item = publisher.publish(claim.messages().getFirst(), material);
                for (int index = 0; index < group.size(); index++) {
                    var value = group.get(index);
                    value.setMaterialId(item.getId());
                    value.setStatus("done");
                    value.setLastError(null);
                    value.setAvailableAt(LocalDateTime.now());
                    // A collected batch receives one acknowledgment, on its first message.
                    value.setReplied(index > 0);
                }
                return true;
            });
            if (!Boolean.TRUE.equals(published)) publisher.discard(prepared);
        } catch (Exception failure) {
            if (prepared != null) publisher.discard(prepared);
            transactions.executeWithoutResult(tx -> {
                var group = lockReceipts(claim.ids());
                if (!group.stream().allMatch(value -> owns(value, claim))) return;
                for (var value : group) {
                    boolean terminal = failure instanceof SecurityException
                            || failure instanceof IllegalArgumentException
                            || value.getAttempts() >= 3;
                    value.setStatus(terminal ? "failed" : "pending");
                    value.setLastError(
                            failure instanceof SecurityException ? "发送者未绑定有效系统账号或无发布权限" : "素材处理失败，请检查图片、配置和服务连接");
                    value.setAvailableAt(LocalDateTime.now().plusSeconds(30L * value.getAttempts()));
                }
            });
            log.warn(
                    "素材消息处理失败 inboxId={} failureType={}", id, failure.getClass().getSimpleName());
        }
    }

    private List<FeishuMaterialInbox> lockReceipts(List<Long> ids) {
        List<FeishuMaterialInbox> values = new ArrayList<>();
        for (Long id : ids.stream().sorted().toList())
            values.add(inbox.lockById(id).orElseThrow());
        return values;
    }

    private boolean owns(FeishuMaterialInbox receipt, Claim claim) {
        return "processing".equals(receipt.getStatus()) && Objects.equals(receipt.getProcessingToken(), claim.token());
    }

    private void reply(Long id) {
        FeishuMaterialInbox receipt = transactions.execute(tx -> {
            FeishuMaterialInbox value = inbox.lockById(id).orElseThrow();
            if (!"done".equals(value.getStatus())
                    || value.isReplied()
                    || value.getReplyAttempts() >= 3
                    || value.getAvailableAt().isAfter(LocalDateTime.now())) return null;
            value.setReplyAttempts(value.getReplyAttempts() + 1);
            value.setAvailableAt(LocalDateTime.now().plusMinutes(1));
            return value;
        });
        if (receipt == null) return;
        try {
            String link = siteUrl != null && siteUrl.matches("https?://[^\\s]+") ? "\n" + siteUrl : "";
            gateway.reply(receipt.getMessageId(), "已收录到素材广场 · 自由分享，编号 " + receipt.getMaterialId() + "。" + link);
            transactions.executeWithoutResult(
                    tx -> inbox.lockById(id).orElseThrow().setReplied(true));
        } catch (Exception failure) {
            log.warn(
                    "素材收录回执暂未发送 inboxId={} failureType={}",
                    id,
                    failure.getClass().getSimpleName());
        }
    }
}
