package com.emie.designpm.points.repository;

import com.emie.designpm.entity.PointRule;
import jakarta.persistence.LockModeType;
import java.util.List;
import java.util.Optional;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Lock;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;

public interface PointRuleRepository extends JpaRepository<PointRule, Long> {
    Optional<PointRule> findByRuleCode(String ruleCode);

    // Keep a rule available until the transaction recording its new reference commits.
    @Lock(LockModeType.PESSIMISTIC_READ)
    @Query("select r from PointRule r where r.ruleCode = :ruleCode")
    Optional<PointRule> findByRuleCodeForBinding(@Param("ruleCode") String ruleCode);

    @Lock(LockModeType.PESSIMISTIC_WRITE)
    @Query("select r from PointRule r where r.ruleCode = :ruleCode")
    Optional<PointRule> findByRuleCodeForUpdate(@Param("ruleCode") String ruleCode);

    @Query(
            """
            select case when
                exists (select t.id from SubTask t
                    where upper(t.pointRuleCode) = :ruleCode or upper(t.pendingChangeRuleCode) = :ruleCode)
                or exists (select v.id from SubTaskDeliveryVersion v where upper(v.pointRuleCode) = :ruleCode)
                or exists (select l.id from PointLedger l where upper(l.ruleCode) = :ruleCode
                    or substring(upper(l.ruleCode), 1, length(:ruleCode) + 1) = concat(:ruleCode, ':'))
                or exists (select a.id from PointAdjustmentLedger a where upper(a.ruleCode) = :ruleCode)
                or exists (select d.id from DesignRequirement d where upper(d.pointRuleCode) = :ruleCode)
                or exists (select f.id from PointTaskForecast f where upper(f.pointRuleCode) = :ruleCode)
                or exists (select c.id from SubTaskRejectionCycle c
                    where locate(concat('"POINTRULECODE":"', :ruleCode, '"'), upper(c.priorReviewSnapshotJson)) > 0)
                or exists (select h.id from ActivityLog h where h.entityType = 'sub_task'
                    and (locate(concat('"POINTRULECODE":"', :ruleCode, '"'), upper(h.beforeData)) > 0
                        or locate(concat('"POINTRULECODE":"', :ruleCode, '"'), upper(h.afterData)) > 0
                        or locate(concat('"PENDINGCHANGERULECODE":"', :ruleCode, '"'), upper(h.beforeData)) > 0
                        or locate(concat('"PENDINGCHANGERULECODE":"', :ruleCode, '"'), upper(h.afterData)) > 0))
                then true else false end
            from PointRule r where r.ruleCode = :ruleCode
            """)
    boolean isReferenced(@Param("ruleCode") String ruleCode);

    boolean existsByRuleCodeStartingWith(String prefix);

    List<PointRule> findAllByOrderByRuleCodeAsc();
}
