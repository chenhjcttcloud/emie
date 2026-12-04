package com.emie.designpm.feishu.repository;

import com.emie.designpm.entity.FeishuMaterialInbox;
import jakarta.persistence.LockModeType;
import java.time.LocalDateTime;
import java.util.List;
import java.util.Optional;
import org.springframework.data.domain.Pageable;
import org.springframework.data.jpa.repository.*;
import org.springframework.data.repository.query.Param;

public interface FeishuMaterialInboxRepository extends JpaRepository<FeishuMaterialInbox, Long> {
    Optional<FeishuMaterialInbox> findByMessageId(String messageId);

    List<FeishuMaterialInbox> findByBatchKeyOrderById(String batchKey);

    @Query("select i.id from FeishuMaterialInbox i where i.batchKey=:key order by i.id")
    List<Long> batchIds(@Param("key") String key);

    @Query(
            "select i from FeishuMaterialInbox i where i.senderOpenId=:sender and i.status='pending' and i.attempts=0 and i.batchKey is not null and i.availableAt>:now order by i.id desc")
    List<FeishuMaterialInbox> openPhotoBatches(@Param("sender") String sender, @Param("now") LocalDateTime now);

    @Lock(LockModeType.PESSIMISTIC_WRITE)
    @Query("select i from FeishuMaterialInbox i where i.id=:id")
    Optional<FeishuMaterialInbox> lockById(@Param("id") Long id);

    @Query(
            "select i from FeishuMaterialInbox i where (i.status='pending' and i.availableAt<=:now) or (i.status='processing' and i.processingAt<:expired) order by i.id")
    List<FeishuMaterialInbox> pending(
            @Param("now") LocalDateTime now, @Param("expired") LocalDateTime expired, Pageable page);

    @Query(
            "select i from FeishuMaterialInbox i where i.status='done' and i.replied=false and i.replyAttempts<3 and i.availableAt<=:now order by i.id")
    List<FeishuMaterialInbox> replies(@Param("now") LocalDateTime now, Pageable page);
}
