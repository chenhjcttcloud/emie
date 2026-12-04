package com.emie.designpm.feishu.service;

import com.emie.designpm.admin.repository.UserRepository;
import com.emie.designpm.entity.MaterialMarketItem;
import com.emie.designpm.entity.User;
import com.emie.designpm.file.service.FileArchiveService;
import com.emie.designpm.materialmarket.service.MaterialMarketService;
import com.fasterxml.jackson.core.JsonProcessingException;
import com.fasterxml.jackson.databind.ObjectMapper;
import java.io.ByteArrayInputStream;
import java.io.IOException;
import java.net.URI;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.LinkOption;
import java.nio.file.Path;
import java.nio.file.StandardOpenOption;
import java.util.ArrayList;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Objects;
import java.util.Set;
import java.util.UUID;
import java.util.regex.Pattern;
import javax.imageio.ImageIO;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.transaction.support.TransactionSynchronization;
import org.springframework.transaction.support.TransactionSynchronizationManager;

/** 将已验证的飞书分享转换为现有自由单；不读取来源链接指向的外部网站。 */
@Service
public class FeishuMaterialPublisher {
    private static final Logger log = LoggerFactory.getLogger(FeishuMaterialPublisher.class);
    private static final ObjectMapper JSON = new ObjectMapper();
    private static final int MAX_IMAGES = 5;
    private static final int MAX_IMAGE_BYTES = 10 * 1024 * 1024;
    private static final int MAX_TEXT_LENGTH = 8000;
    private static final Set<String> ALLOWED_ROLES =
            Set.of("admin", "sales", "planner", "promotion", "designer", "supplychain");
    private static final Pattern LINK = Pattern.compile("https?://[^\\s<>\"，。；、）】]+", Pattern.CASE_INSENSITIVE);
    private static final Pattern OWN_FILE =
            Pattern.compile("[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}\\.(?:png|jpg|gif|txt)");
    private final UserRepository users;
    private final FileArchiveService archive;
    private final MaterialMarketService materials;
    private final FeishuMaterialGateway gateway;

    public FeishuMaterialPublisher(
            UserRepository users,
            FileArchiveService archive,
            MaterialMarketService materials,
            FeishuMaterialGateway gateway) {
        this.users = users;
        this.archive = archive;
        this.materials = materials;
        this.gateway = gateway;
    }

    /** 下载与图像校验在发布事务之外进行，避免等待飞书时持有业务行锁。 */
    public PreparedMaterial prepare(FeishuMaterialMessage message) {
        if (message == null || blank(message.messageId()) || blank(message.senderOpenId())) {
            throw new IllegalArgumentException("飞书消息缺少发送人或消息编号");
        }
        User creator = resolveCreator(message.senderOpenId());
        String text = Objects.toString(message.text(), "").strip();
        if (text.length() > MAX_TEXT_LENGTH || text.indexOf('\0') >= 0) {
            throw new IllegalArgumentException("分享文字不能超过8000字或包含无效字符");
        }
        List<String> keys =
                message.imageKeys() == null ? List.of() : new ArrayList<>(new LinkedHashSet<>(message.imageKeys()));
        if (keys.size() > MAX_IMAGES) throw new IllegalArgumentException("每次分享最多支持5张图片");
        if (keys.stream().anyMatch(FeishuMaterialPublisher::blank)) {
            throw new IllegalArgumentException("飞书图片编号不能为空");
        }
        String links = extractLinks(text);
        if (keys.isEmpty() && links.isBlank()) throw new IllegalArgumentException("请发送图片或完整的http/https来源链接");
        List<Path> created = new ArrayList<>();
        List<PreparedFile> files = new ArrayList<>();
        try {
            Path uploadRoot = uploadRoot();
            Files.createDirectories(uploadRoot);
            for (String key : keys) {
                FeishuMaterialGateway.Image image = gateway.downloadImage(message.messageId(), key);
                byte[] bytes = image == null ? null : image.bytes();
                ImageFormat format = validateImage(bytes);
                files.add(writeFile(
                        uploadRoot,
                        bytes,
                        "飞书分享-" + (files.size() + 1) + "." + format.extension(),
                        format.extension(),
                        format.mimeType(),
                        created));
            }
            boolean imageShare = !files.isEmpty();
            if (!imageShare) {
                String content = "飞书来源链接分享\n\n原始分享内容：\n" + text + "\n\n来源链接（仅保存来源，未抓取商品信息）：\n" + links + "\n";
                files.add(writeFile(
                        uploadRoot,
                        content.getBytes(StandardCharsets.UTF_8),
                        "来源链接.txt",
                        "txt",
                        "text/plain",
                        created));
            }
            String source = text.isBlank() ? "飞书图片分享" : text;
            if (!imageShare) source += "\n（仅保存来源链接，未抓取商品信息。）";
            String title = text.lines()
                    .map(String::strip)
                    .filter(line -> !line.isEmpty())
                    .findFirst()
                    .orElse("飞书图片分享");
            return new PreparedMaterial(
                    message.messageId(),
                    message.senderOpenId(),
                    creator.getUserId(),
                    truncate(title, 120),
                    source,
                    links,
                    imageShare,
                    List.copyOf(files));
        } catch (RuntimeException e) {
            cleanup(created);
            throw e;
        } catch (IOException e) {
            cleanup(created);
            throw new IllegalStateException("无法保存飞书分享文件，请稍后重试", e);
        }
    }

    /** 队列已明确归入同批的纯图片消息，仍分别使用原消息编号下载各自图片。 */
    public PreparedMaterial prepareBatch(List<FeishuMaterialMessage> messages) {
        if (messages == null || messages.isEmpty() || messages.getFirst() == null) {
            throw new IllegalArgumentException("图片批次不能为空");
        }
        FeishuMaterialMessage first = messages.getFirst();
        int imageCount = 0;
        for (FeishuMaterialMessage message : messages) {
            if (message == null
                    || blank(message.messageId())
                    || blank(message.senderOpenId())
                    || !Objects.equals(first.senderOpenId(), message.senderOpenId())
                    || !blank(message.text())
                    || message.imageKeys() == null
                    || message.imageKeys().isEmpty()) {
                throw new IllegalArgumentException("同一图片批次须为同一发送人的纯图片消息");
            }
            imageCount += message.imageKeys().size();
            if (imageCount > MAX_IMAGES) throw new IllegalArgumentException("每批分享最多支持5张图片");
        }
        List<PreparedMaterial> prepared = new ArrayList<>();
        try {
            List<PreparedFile> files = new ArrayList<>();
            String creatorId = null;
            for (FeishuMaterialMessage message : messages) {
                PreparedMaterial member = prepare(message);
                prepared.add(member);
                if (creatorId == null) creatorId = member.creatorId();
                if (!Objects.equals(creatorId, member.creatorId())) {
                    throw new SecurityException("飞书账号关联已变化，请重新分享");
                }
                files.addAll(member.files());
            }
            return new PreparedMaterial(
                    first.messageId(),
                    first.senderOpenId(),
                    creatorId,
                    "飞书图片分享",
                    "飞书图片分享（共" + files.size() + "张）",
                    "",
                    true,
                    List.copyOf(files));
        } catch (RuntimeException failure) {
            prepared.forEach(this::discard);
            throw failure;
        }
    }

    /** 加入队列处理者的事务，使素材与消息成功状态一同提交。 */
    @Transactional(rollbackFor = Exception.class)
    public MaterialMarketItem publish(FeishuMaterialMessage message, PreparedMaterial prepared) {
        Objects.requireNonNull(prepared, "待发布素材不能为空");
        if (TransactionSynchronizationManager.isSynchronizationActive()) {
            TransactionSynchronizationManager.registerSynchronization(new TransactionSynchronization() {
                @Override
                public void afterCompletion(int status) {
                    if (status != STATUS_COMMITTED) discard(prepared);
                }
            });
        }
        try {
            if (message == null
                    || !Objects.equals(message.messageId(), prepared.messageId())
                    || !Objects.equals(message.senderOpenId(), prepared.senderOpenId())) {
                throw new SecurityException("待发布素材与飞书消息不匹配");
            }
            // 首次读取即加锁，避免先按 openId 查询后复用一级缓存中的旧账号状态。
            User creator = users.findByUserIdForUpdate(prepared.creatorId())
                    .orElseThrow(() -> new SecurityException("系统账号不存在，请先登录产品系统绑定飞书"));
            requireActive(creator);
            if (!Objects.equals(creator.getFeishuOpenId(), message.senderOpenId())) {
                throw new SecurityException("飞书账号关联已变化，请重新分享");
            }
            for (PreparedFile file : prepared.files()) {
                Path path = ownedPath(file.storedName());
                if (!Files.isRegularFile(path, LinkOption.NOFOLLOW_LINKS) || Files.size(path) != file.size()) {
                    throw new IllegalStateException("待发布文件已失效，请重新分享");
                }
                archive.recordUpload(
                        file.storedName(),
                        file.originalName(),
                        file.size(),
                        file.mimeType(),
                        null,
                        null,
                        creator.getUserId());
            }
            String filesJson = encode(prepared.files().stream()
                    .map(file -> Map.of("storedName", file.storedName()))
                    .toList());
            return materials.publish(
                    Map.of(
                            "postType",
                            "free",
                            "freeCategory",
                            "brainstorming",
                            "title",
                            prepared.title(),
                            "freeContentJson",
                            encode(Map.of(
                                    "inspirationSource", prepared.inspirationSource(),
                                    "materialType", prepared.imageShare() ? "图片参考" : "链接分享",
                                    "relatedLinks", prepared.relatedLinks())),
                            "filesJson",
                            filesJson,
                            "referenceImagesJson",
                            prepared.imageShare() ? filesJson : "[]"),
                    creator.getUserId());
        } catch (RuntimeException e) {
            discard(prepared);
            throw e;
        } catch (IOException e) {
            discard(prepared);
            throw new IllegalStateException("无法读取待发布文件，请重新分享", e);
        }
    }

    /** 只清理本次准备阶段生成的文件，不触碰其他上传或归档数据。 */
    public void discard(PreparedMaterial prepared) {
        if (prepared == null) return;
        cleanup(prepared.files().stream()
                .map(file -> ownedPath(file.storedName()))
                .toList());
    }

    private User resolveCreator(String openId) {
        User creator =
                users.findByFeishuOpenId(openId).orElseThrow(() -> new SecurityException("未找到关联账号，请先登录产品系统绑定飞书"));
        requireActive(creator);
        return creator;
    }

    private static void requireActive(User user) {
        if (!"active".equals(user.getStatus()) || !ALLOWED_ROLES.contains(Objects.toString(user.getRole(), ""))) {
            throw new SecurityException("账号未启用或尚未分配角色，请联系管理员");
        }
    }

    private static ImageFormat validateImage(byte[] bytes) throws IOException {
        if (bytes == null || bytes.length == 0 || bytes.length > MAX_IMAGE_BYTES) {
            throw new IllegalArgumentException("分享图片不能为空且不能超过10MB");
        }
        try (var input = ImageIO.createImageInputStream(new ByteArrayInputStream(bytes))) {
            if (input == null) throw new IllegalArgumentException("图片格式无效，仅支持PNG、JPEG或GIF");
            var readers = ImageIO.getImageReaders(input);
            if (!readers.hasNext()) throw new IllegalArgumentException("图片格式无效，仅支持PNG、JPEG或GIF");
            var reader = readers.next();
            try {
                reader.setInput(input, true, true);
                ImageFormat format =
                        switch (reader.getFormatName().toLowerCase(Locale.ROOT)) {
                            case "png" -> new ImageFormat("png", "image/png");
                            case "jpeg", "jpg" -> new ImageFormat("jpg", "image/jpeg");
                            case "gif" -> new ImageFormat("gif", "image/gif");
                            default -> throw new IllegalArgumentException("仅支持PNG、JPEG或GIF图片");
                        };
                int width = reader.getWidth(0), height = reader.getHeight(0);
                if (width <= 0
                        || height <= 0
                        || width > 16384
                        || height > 16384
                        || (long) width * height > 25_000_000) {
                    throw new IllegalArgumentException("图片尺寸过大，请压缩后重新分享");
                }
                if (reader.read(0) == null) throw new IllegalArgumentException("无法解码分享图片");
                return format;
            } finally {
                reader.dispose();
            }
        }
    }

    private PreparedFile writeFile(
            Path root, byte[] bytes, String originalName, String extension, String mimeType, List<Path> created)
            throws IOException {
        String storedName = UUID.randomUUID() + "." + extension;
        Path path = root.resolve(storedName);
        try (var output = Files.newOutputStream(path, StandardOpenOption.CREATE_NEW, StandardOpenOption.WRITE)) {
            created.add(path);
            output.write(bytes);
        }
        return new PreparedFile(storedName, originalName, mimeType, bytes.length);
    }

    private Path uploadRoot() {
        return archive.getUploadPath().toAbsolutePath().normalize();
    }

    private Path ownedPath(String storedName) {
        if (storedName == null || !OWN_FILE.matcher(storedName).matches()) {
            throw new IllegalArgumentException("待发布文件名称无效");
        }
        return uploadRoot().resolve(storedName);
    }

    private static String extractLinks(String text) {
        Set<String> links = new LinkedHashSet<>();
        var matcher = LINK.matcher(text);
        while (matcher.find()) {
            String link = matcher.group().replaceAll("[)\\]}>;,]+$", "");
            try {
                URI uri = URI.create(link);
                if (uri.getHost() != null
                        && Set.of("http", "https").contains(uri.getScheme().toLowerCase(Locale.ROOT))) {
                    links.add(uri.getScheme().toLowerCase(Locale.ROOT) + link.substring(link.indexOf(':')));
                }
            } catch (IllegalArgumentException ignored) {
                // 原始内容仍保留在灵感来源中；无效地址不作为可点击的来源链接。
            }
        }
        return String.join("\n", links);
    }

    private static String encode(Object value) {
        try {
            return JSON.writeValueAsString(value);
        } catch (JsonProcessingException e) {
            throw new IllegalArgumentException("分享内容无法转换为素材", e);
        }
    }

    private static String truncate(String value, int maxLength) {
        if (value.length() <= maxLength) return value;
        int end = Character.isHighSurrogate(value.charAt(maxLength - 1)) ? maxLength - 1 : maxLength;
        return value.substring(0, end);
    }

    private static boolean blank(String value) {
        return value == null || value.isBlank();
    }

    private static void cleanup(List<Path> paths) {
        for (Path path : paths) {
            try {
                Files.deleteIfExists(path);
            } catch (IOException e) {
                log.warn("清理未发布飞书素材失败 storedName={}", path.getFileName(), e);
            }
        }
    }

    public record PreparedMaterial(
            String messageId,
            String senderOpenId,
            String creatorId,
            String title,
            String inspirationSource,
            String relatedLinks,
            boolean imageShare,
            List<PreparedFile> files) {
        public PreparedMaterial {
            files = List.copyOf(files);
        }
    }

    private record PreparedFile(String storedName, String originalName, String mimeType, long size) {}

    private record ImageFormat(String extension, String mimeType) {}
}
