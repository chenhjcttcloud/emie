package com.emie.designpm.points.repository;

import com.emie.designpm.entity.PointLedger;
import java.time.LocalDateTime;
import java.util.Collection;
import java.util.List;
import org.springframework.data.domain.Page;
import org.springframework.data.domain.Pageable;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Modifying;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;

public interface PointLedgerRepository extends JpaRepository<PointLedger, Long> {
    boolean existsByUserIdAndSubTaskIdAndRuleCode(String userId, Long subTaskId, String ruleCode);

    boolean existsBySubTaskIdAndUserIdAndPointsGreaterThan(Long subTaskId, String userId, Double points);

    List<PointLedger> findByUserIdOrderByCreatedAtDescIdDesc(String userId);

    Page<PointLedger> findByUserId(String userId, Pageable pageable);

    List<PointLedger> findBySubTaskId(Long subTaskId);

    @Query("SELECT l FROM PointLedger l WHERE l.subTaskId IN :subTaskIds")
    List<PointLedger> findBySubTaskIdIn(@Param("subTaskIds") Collection<Long> subTaskIds);

    @Modifying
    @Query("DELETE FROM PointLedger l WHERE l.subTaskId IN :subTaskIds")
    void deleteBySubTaskIds(@Param("subTaskIds") Collection<Long> subTaskIds);

    @Query("select coalesce(sum(l.points), 0) from PointLedger l where l.userId = :userId")
    double sumPointsByUserId(@Param("userId") String userId);

    @Query(
            "select coalesce(sum(l.points), 0) from PointLedger l where l.userId = :userId and l.countInPerformance = true")
    double sumPerformancePointsByUserId(@Param("userId") String userId);

    @Query("select l.userId, coalesce(sum(l.points), 0) from PointLedger l " + "where l.countInPerformance = true and "
            + "((:month is not null and l.accountingMonth = :month) or "
            + " (:month is null and (:from is null or (l.createdAt >= :from and l.createdAt < :to)))) "
            + "group by l.userId")
    List<Object[]> sumPerformancePointsByMonth(
            @Param("month") String month, @Param("from") LocalDateTime from, @Param("to") LocalDateTime to);

    @Query("select l.userId, coalesce(sum(l.points), 0) from PointLedger l "
            + "where l.countInPerformance = true and l.accountingMonth between :fromMonth and :toMonth "
            + "group by l.userId")
    List<Object[]> sumPerformancePointsBetweenMonths(
            @Param("fromMonth") String fromMonth, @Param("toMonth") String toMonth);
}
