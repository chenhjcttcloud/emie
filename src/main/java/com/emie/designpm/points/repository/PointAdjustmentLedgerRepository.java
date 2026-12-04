package com.emie.designpm.points.repository;

import com.emie.designpm.entity.PointAdjustmentLedger;
import jakarta.persistence.LockModeType;
import java.time.LocalDateTime;
import java.util.*;
import org.springframework.data.domain.Pageable;
import org.springframework.data.jpa.repository.*;
import org.springframework.data.repository.query.Param;

public interface PointAdjustmentLedgerRepository extends JpaRepository<PointAdjustmentLedger, Long> {
    @Query("select a.userId, coalesce(sum(a.points), 0) from PointAdjustmentLedger a "
            + "where a.accountingMonth between :fromMonth and :toMonth group by a.userId")
    List<Object[]> sumPointsBetweenMonths(@Param("fromMonth") String fromMonth, @Param("toMonth") String toMonth);

    java.util.List<PointAdjustmentLedger> findBySourceTypeAndSourceIdIn(
            String sourceType, java.util.Collection<Long> sourceIds);

    Optional<PointAdjustmentLedger> findBySourceTypeAndSourceId(String type, Long sourceId);

    List<PointAdjustmentLedger> findBySourceTypeAndSubTaskIdIn(String sourceType, Collection<Long> subTaskIds);

    @Query(
            """
            SELECT a FROM PointAdjustmentLedger a
            WHERE a.sourceType = :sourceType AND a.subTaskId IS NULL AND a.points < 0
                AND EXISTS (
                    SELECT l.id FROM PointLedger l
                    WHERE l.subTaskId = :taskId AND l.userId = a.userId AND l.points > 0
                )
            ORDER BY a.createdAt DESC, a.id DESC
            """)
    List<PointAdjustmentLedger> findUnlinkedDebitsForSubTask(
            @Param("sourceType") String sourceType, @Param("taskId") Long taskId, Pageable pageable);

    @Lock(LockModeType.PESSIMISTIC_WRITE)
    @Query("SELECT a FROM PointAdjustmentLedger a WHERE a.id = :id")
    Optional<PointAdjustmentLedger> findByIdForUpdate(@Param("id") Long id);

    List<PointAdjustmentLedger> findByUserIdOrderByCreatedAtDescIdDesc(String userId);
    /** 指定来源类型的最大 sourceId；无记录时返回 0。用于 MANUAL 手工调账生成自增 sourceId（唯一约束 (source_type,source_id) 兜底并发）。 */
    @Query("select coalesce(max(a.sourceId),0) from PointAdjustmentLedger a where a.sourceType=:sourceType")
    long maxSourceIdByType(@Param("sourceType") String sourceType);

    @Query("select coalesce(sum(a.points),0) from PointAdjustmentLedger a where a.userId=:userId")
    double sumPointsByUserId(@Param("userId") String userId);
    /** 月度归月口径与流水统一（P1-4）：指定月份按 accounting_month 归月，未指定月份时按入账时间区间归月（与 PointLedgerRepository.sumPerformancePointsByMonth 一致）。 */
    @Query("select a.userId, coalesce(sum(a.points), 0) from PointAdjustmentLedger a "
            + "where ((:month is not null and a.accountingMonth = :month) or "
            + " (:month is null and (:from is null or (a.createdAt >= :from and a.createdAt < :to)))) "
            + "group by a.userId")
    List<Object[]> sumPointsByMonth(
            @Param("month") String month, @Param("from") LocalDateTime from, @Param("to") LocalDateTime to);

    @Query(
            "SELECT CASE WHEN COUNT(a)>0 THEN true ELSE false END FROM PointAdjustmentLedger a WHERE "
                    + "(a.sourceType='APPEAL' AND a.sourceId IN :appealIds) OR (a.sourceType='TASK_WITHDRAWAL' AND a.sourceId IN :withdrawalIds)")
    boolean hasProjectRelated(
            @Param("appealIds") Collection<Long> appealIds, @Param("withdrawalIds") Collection<Long> withdrawalIds);

    /** 删除项目关联的调账记录：异议（APPEAL，按 appealId）与退单（TASK_WITHDRAWAL，按 withdrawalId）。 */
    @Modifying
    @Query("DELETE FROM PointAdjustmentLedger a WHERE " + "(a.sourceType = 'APPEAL' AND a.sourceId IN :appealIds) OR "
            + "(a.sourceType = 'TASK_WITHDRAWAL' AND a.sourceId IN :withdrawalIds)")
    void deleteProjectRelated(
            @Param("appealIds") Collection<Long> appealIds, @Param("withdrawalIds") Collection<Long> withdrawalIds);
}
