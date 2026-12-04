package com.emie.designpm.points.service;

import static org.junit.jupiter.api.Assertions.*;

import java.util.*;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.jdbc.core.namedparam.NamedParameterJdbcTemplate;
import org.springframework.jdbc.datasource.DriverManagerDataSource;

class PointAuditServiceTest {
    JdbcTemplate jdbc;
    PointAuditService service;

    @BeforeEach
    void setup() {
        var ds = new DriverManagerDataSource(
                "jdbc:h2:mem:" + UUID.randomUUID() + ";MODE=MySQL;DB_CLOSE_DELAY=-1", "sa", "");
        jdbc = new JdbcTemplate(ds);
        service = new PointAuditService(new NamedParameterJdbcTemplate(ds));
        jdbc.execute("CREATE TABLE task_withdrawals(id BIGINT,sub_task_id BIGINT)");
        jdbc.execute(
                "CREATE TABLE point_appeals(id BIGINT,point_ledger_id BIGINT,admin_reviewed_at TIMESTAMP,admin_user_id VARCHAR(100))");
        jdbc.execute("CREATE TABLE design_requirements(id BIGINT,name VARCHAR(100))");
        jdbc.execute("CREATE TABLE projects(id BIGINT,product_name VARCHAR(100))");
        jdbc.execute(
                "CREATE TABLE po_monthly_progress(id BIGINT,po_project_id BIGINT,confirmed_at TIMESTAMP,confirmed_by VARCHAR(100))");
        jdbc.execute("CREATE TABLE po_point_projects(id BIGINT,name VARCHAR(100))");
        jdbc.execute("CREATE TABLE users(user_id VARCHAR(100),name VARCHAR(100))");
        jdbc.execute("CREATE TABLE sub_tasks(id BIGINT,name VARCHAR(100),project_id BIGINT,designer_id VARCHAR(100))");
        jdbc.execute(
                "CREATE TABLE sub_task_delivery_versions(id BIGINT,sub_task_id BIGINT,version_no INT,submitted_by_id VARCHAR(100),point_request_id VARCHAR(36),expected_points DECIMAL(12,2),point_rule_code VARCHAR(80),submitted_at TIMESTAMP,confirmed_at TIMESTAMP,confirmed_by VARCHAR(100))");
        jdbc.execute(
                "CREATE TABLE point_ledgers(id BIGINT,user_id VARCHAR(100),sub_task_id BIGINT,rule_code VARCHAR(128),rule_description VARCHAR(255),points DECIMAL(12,2),reason VARCHAR(500),created_by VARCHAR(100),created_at TIMESTAMP,submitted_at TIMESTAMP,confirmed_at TIMESTAMP,delivery_version_id BIGINT)");
        jdbc.execute(
                "CREATE TABLE point_adjustment_ledgers(id BIGINT,user_id VARCHAR(100),source_type VARCHAR(40),source_id BIGINT,sub_task_id BIGINT,rule_code VARCHAR(80),rule_description VARCHAR(255),points DECIMAL(12,2),reason VARCHAR(500),created_by VARCHAR(100),created_at TIMESTAMP,submitted_at TIMESTAMP)");
        jdbc.execute("INSERT INTO users VALUES('d','设计师'),('p','企划')");
        jdbc.execute("INSERT INTO sub_tasks VALUES(1,'设计',10,'d')");
    }

    @Test
    void unionFiltersSummaryAndPagingPreserveFractionalAndNegativePoints() {
        jdbc.execute(
                "INSERT INTO point_ledgers(id,user_id,sub_task_id,rule_code,points,created_at) VALUES(1,'d',1,'RULE:BASE',2.5,'2026-10-08 23:59:59')");
        jdbc.execute(
                "INSERT INTO point_adjustment_ledgers(id,user_id,source_type,source_id,points,created_at) VALUES(1,'d','MANUAL',1,-1,'2026-10-08 12:00:00')");
        var r = service.logs(Map.of("from", "2026-10-08", "to", "2026-10-08"), 0, 1);
        assertEquals(2L, r.get("total"));
        assertEquals(1, ((List<?>) r.get("items")).size());
        var summary = (Map<?, ?>) r.get("summary");
        assertEquals(1.5, ((Number) summary.get("NET")).doubleValue());
        assertEquals(1L, service.logs(Map.of("sign", "negative"), 0, 20).get("total"));
        assertEquals(1L, service.logs(Map.of("source", "TASK_BASE"), 0, 20).get("total"));
    }

    @Test
    void personKeywordMatchesAccountOrNameAndKeepsSummaryScopedAcrossPages() {
        jdbc.execute("INSERT INTO users VALUES('feishu_zhang','张小明'),('feishu_li','李明')");
        jdbc.execute(
                "INSERT INTO point_ledgers(id,user_id,sub_task_id,rule_code,points,created_at) VALUES(1,'feishu_zhang',1,'RULE:BASE',2.5,'2026-10-08 10:00:00'),(2,'feishu_li',1,'RULE:BASE',100,'2026-10-08 11:00:00')");
        jdbc.execute(
                "INSERT INTO point_adjustment_ledgers(id,user_id,source_type,points,created_at) VALUES(1,'feishu_zhang','MANUAL',-1,'2026-10-08 12:00:00')");

        for (String keyword : List.of("张小明", "小明", "feishu_zhang", " ZHANG ")) {
            var result = service.logs(Map.of("personKeyword", keyword), 0, 1);
            assertEquals(2L, result.get("total"));
            assertEquals(2L, result.get("totalPages"));
            var rows = (List<Map<String, Object>>) result.get("items");
            assertEquals("feishu_zhang", rows.get(0).get("USERID"));
            var summary = (Map<?, ?>) result.get("summary");
            assertEquals(2.5, ((Number) summary.get("POSITIVE")).doubleValue());
            assertEquals(-1.0, ((Number) summary.get("NEGATIVE")).doubleValue());
            assertEquals(1.5, ((Number) summary.get("NET")).doubleValue());
        }
        assertEquals(3L, service.logs(Map.of("personKeyword", "明"), 0, 20).get("total"));
        assertEquals(
                1L,
                service.logs(Map.of("personKeyword", "张", "sign", "negative"), 0, 20)
                        .get("total"));
        assertEquals(
                1L,
                service.logs(Map.of("personKeyword", "张", "source", "TASK_BASE"), 0, 20)
                        .get("total"));
        assertEquals(0L, service.logs(Map.of("personKeyword", "不存在"), 0, 20).get("total"));
        assertEquals(2L, service.logs(Map.of("userId", "feishu_zhang"), 0, 20).get("total"));
        assertEquals(0L, service.logs(Map.of("userId", "zhang"), 0, 20).get("total"));
    }

    @Test
    void personKeywordTreatsWildcardsLiterallyAndMatchesAccountsWithoutUserProfiles() {
        jdbc.execute("INSERT INTO users VALUES('literal_100%!','特殊人员')");
        jdbc.execute(
                "INSERT INTO point_adjustment_ledgers(id,user_id,source_type,points,created_at) VALUES(1,'literal_100%!','MANUAL',1,'2026-10-08 10:00:00'),(2,'literalX100anything!','MANUAL',2,'2026-10-08 10:00:00'),(3,'removed-account','MANUAL',3,'2026-10-08 10:00:00')");
        for (String keyword : List.of("_100%!", "%", "_")) {
            var result = service.logs(Map.of("personKeyword", keyword), 0, 20);
            assertEquals(1L, result.get("total"));
            var rows = (List<Map<String, Object>>) result.get("items");
            assertEquals("literal_100%!", rows.get(0).get("USERID"));
        }
        assertEquals(1L, service.logs(Map.of("personKeyword", "removed"), 0, 20).get("total"));
    }

    @Test
    void auditPersonKeywordScopesAnomaliesAndHistoricalCountUsingSamePeopleAndDates() {
        jdbc.execute("INSERT INTO users VALUES('designer_zhang','张小明'),('designer_li','李明')");
        jdbc.execute(
                "INSERT INTO sub_task_delivery_versions(id,sub_task_id,version_no,submitted_by_id,expected_points,point_rule_code,submitted_at,confirmed_at) VALUES(1,1,1,'designer_zhang',2,'RULE','2026-10-08 10:00:00','2026-10-08 11:00:00'),(2,1,2,'designer_li',2,'RULE','2026-10-08 10:00:00','2026-10-08 11:00:00'),(3,1,3,'designer_zhang',NULL,NULL,'2026-10-08 12:00:00',NULL),(4,1,4,'designer_li',NULL,NULL,'2026-10-08 12:00:00',NULL),(5,1,5,'designer_zhang',NULL,NULL,'2026-10-09 12:00:00',NULL),(6,1,6,'designer_zhang',2,'RULE','2026-10-09 10:00:00','2026-10-09 11:00:00')");
        for (String keyword : List.of("张小明", "小明", "designer_zhang", " ZHANG ")) {
            var result =
                    service.audit(Map.of("personKeyword", keyword, "from", "2026-10-08", "to", "2026-10-08"), 0, 20);
            assertEquals(1L, result.get("total"));
            assertEquals(1L, result.get("historicalCount"));
            var rows = (List<Map<String, Object>>) result.get("items");
            assertEquals("designer_zhang", rows.get(0).get("USERID"));
            assertEquals("MISSING_LEDGER", rows.get(0).get("ISSUE"));
        }
        var exact = service.audit(Map.of("userId", "designer_zhang"), 0, 20);
        assertEquals(2L, exact.get("total"));
        assertEquals(2L, exact.get("historicalCount"));
        var noMatch = service.audit(Map.of("personKeyword", "不存在"), 0, 20);
        assertEquals(0L, noMatch.get("total"));
        assertEquals(0L, noMatch.get("historicalCount"));
    }

    @Test
    void manualAdjustmentUsesBookingTimeForSubmissionAndConfirmation() {
        jdbc.execute("INSERT INTO users VALUES('admin-1','管理员')");
        jdbc.execute(
                "INSERT INTO point_adjustment_ledgers(id,user_id,source_type,source_id,points,created_by,created_at) VALUES(1,'d','MANUAL',1,-0.25,'admin-1','2026-10-12 15:00:00'),(2,'d','MANUAL',2,1.5,'removed-admin','2026-10-12 16:00:00')");
        jdbc.execute("UPDATE point_adjustment_ledgers SET sub_task_id=1 WHERE id=1");
        var rows = (List<Map<String, Object>>)
                service.logs(Map.of("source", "MANUAL"), 0, 20).get("items");
        assertEquals(2, rows.size());
        for (var row : rows) {
            assertEquals(row.get("CREATEDAT"), row.get("CONFIRMEDAT"));
            assertEquals(row.get("CREATEDBY"), row.get("CONFIRMEDBY"));
            assertEquals(row.get("CREATEDBYNAME"), row.get("CONFIRMEDBYNAME"));
            assertNotNull(row.get("SUBMITTEDAT"));
            assertEquals(row.get("CREATEDAT"), row.get("SUBMITTEDAT"));
        }
        assertEquals("管理员", rows.get(1).get("CONFIRMEDBYNAME"));
        assertEquals("removed-admin", rows.get(0).get("CONFIRMEDBY"));
        assertEquals("sub_task", rows.get(1).get("BUSINESSTYPE"));
        assertEquals(10L, rows.get(1).get("PROJECTID"));
        assertEquals("设计", rows.get(1).get("BUSINESSNAME"));
        assertNull(rows.get(0).get("PROJECTID"));
    }

    @Test
    void otherAdjustmentSourcesKeepTheirOwnConfirmationDetails() {
        jdbc.execute("INSERT INTO users VALUES('admin-1','管理员')");
        jdbc.execute("INSERT INTO point_appeals VALUES(1,NULL,'2026-10-10 10:00:00','p')");
        jdbc.execute("INSERT INTO po_monthly_progress VALUES(1,NULL,'2026-10-11 11:00:00','p')");
        jdbc.execute(
                "INSERT INTO point_adjustment_ledgers(id,user_id,source_type,source_id,points,created_by,created_at) VALUES(1,'d','APPEAL',1,1,'admin-1','2026-10-12 15:00:00'),(2,'d','PO_PROGRESS',1,1,'admin-1','2026-10-12 15:00:00'),(3,'d','MATERIAL_MARKET',1,1,'admin-1','2026-10-12 15:00:00')");
        jdbc.execute("UPDATE point_adjustment_ledgers SET submitted_at='2026-10-09 09:00:00'");
        for (String source : List.of("APPEAL", "PO_PROGRESS")) {
            var rows = (List<Map<String, Object>>)
                    service.logs(Map.of("source", source), 0, 20).get("items");
            assertEquals("2026-10-09T09:00", rows.get(0).get("SUBMITTEDAT"));
            assertEquals("p", rows.get(0).get("CONFIRMEDBY"));
            assertEquals("企划", rows.get(0).get("CONFIRMEDBYNAME"));
            assertNotEquals(rows.get(0).get("CREATEDAT"), rows.get(0).get("CONFIRMEDAT"));
        }
        var rows = (List<Map<String, Object>>)
                service.logs(Map.of("source", "MATERIAL_MARKET"), 0, 20).get("items");
        assertEquals("2026-10-09T09:00", rows.get(0).get("SUBMITTEDAT"));
        assertNull(rows.get(0).get("CONFIRMEDAT"));
        assertNull(rows.get(0).get("CONFIRMEDBY"));
        assertNull(rows.get(0).get("CONFIRMEDBYNAME"));
    }

    @Test
    void auditDistinguishesHistoricalZeroMissingAndMismatch() {
        jdbc.execute(
                "INSERT INTO sub_task_delivery_versions(id,sub_task_id,version_no,expected_points,submitted_at,confirmed_at) VALUES(1,1,1,NULL,'2026-10-08 10:00:00',NULL),(2,1,2,0,'2026-10-08 11:00:00','2026-10-08 12:00:00'),(3,1,3,2,'2026-10-08 13:00:00','2026-10-08 14:00:00'),(4,1,4,3,'2026-10-08 15:00:00','2026-10-08 16:00:00')");
        jdbc.execute(
                "INSERT INTO point_ledgers(id,user_id,sub_task_id,rule_code,points,delivery_version_id) VALUES(1,'d',1,'RULE:CHANGE:1',2,4)");
        jdbc.execute(
                "UPDATE sub_task_delivery_versions SET submitted_by_id='d',point_rule_code='RULE',point_request_id='1'");
        var r = service.audit(Map.of(), 0, 20);
        assertEquals(1L, r.get("historicalCount"));
        assertEquals(2L, r.get("total"));
        var rows = (List<Map<String, Object>>) r.get("items");
        assertEquals(
                Set.of("MISSING_LEDGER", "AMOUNT_MISMATCH"),
                new HashSet<>(rows.stream().map(x -> x.get("ISSUE")).toList()));
    }

    @Test
    void auditDetectsWrongRecipientRuleAndPrematureBooking() {
        jdbc.execute(
                "INSERT INTO sub_task_delivery_versions(id,sub_task_id,version_no,submitted_by_id,expected_points,point_rule_code,submitted_at,confirmed_at) VALUES(1,1,1,'d',2,'R','2026-10-08 10:00:00','2026-10-08 12:00:00'),(2,1,2,'d',2,'R','2026-10-08 10:00:00','2026-10-08 12:00:00'),(3,1,3,'d',2,'R','2026-10-08 10:00:00','2026-10-08 12:00:00')");
        jdbc.execute(
                "INSERT INTO point_ledgers(id,user_id,sub_task_id,rule_code,points,delivery_version_id,created_at) VALUES(1,'p',1,'R:BASE',2,1,'2026-10-08 12:00:00'),(2,'d',1,'OTHER:BASE',2,2,'2026-10-08 12:00:00'),(3,'d',1,'R:BASE',2,3,'2026-10-08 11:00:00')");
        var r = service.audit(Map.of("userId", "d"), 0, 20);
        var rows = (List<Map<String, Object>>) r.get("items");
        assertEquals(
                Set.of("RECIPIENT_MISMATCH", "RULE_MISMATCH", "EARLY_LEDGER"),
                new HashSet<>(rows.stream().map(x -> x.get("ISSUE")).toList()));
    }

    @Test
    void legacyManualApprovalIsAuditedWithItsConfirmationDetails() {
        jdbc.execute(
                "INSERT INTO sub_task_delivery_versions(id,sub_task_id,version_no,submitted_by_id,expected_points,point_rule_code,submitted_at,confirmed_at,confirmed_by) VALUES(7,1,1,'d',12.5,'LEGACY_MANUAL','2026-10-08 10:00:00','2026-10-08 12:00:00','p')");
        jdbc.execute(
                "INSERT INTO point_ledgers(id,user_id,sub_task_id,rule_code,points,created_by,created_at,submitted_at,confirmed_at,delivery_version_id) VALUES(7,'d',1,'LEGACY_MANUAL:APPROVAL:7',12.5,'p','2026-10-08 12:00:01','2026-10-08 10:00:00','2026-10-08 12:00:00',7)");

        var audit = service.audit(Map.of(), 0, 20);
        assertEquals(0L, audit.get("total"));
        var logs = (List<Map<String, Object>>) service.logs(Map.of(), 0, 20).get("items");
        assertEquals("TASK_MANUAL", logs.get(0).get("SOURCE"));
        assertEquals("p", logs.get(0).get("CONFIRMEDBY"));
        assertEquals(
                "2026-10-08T12:00", logs.get(0).get("CONFIRMEDAT").toString().substring(0, 16));
    }

    @Test
    void zeroPointLegacyManualLedgerIsNotReportedAsUnexpected() {
        jdbc.execute(
                "INSERT INTO sub_task_delivery_versions(id,sub_task_id,version_no,submitted_by_id,expected_points,point_rule_code,submitted_at,confirmed_at,confirmed_by) VALUES(8,1,1,'d',0,'LEGACY_MANUAL','2026-10-08 10:00:00','2026-10-08 12:00:00','p')");
        jdbc.execute(
                "INSERT INTO point_ledgers(id,user_id,sub_task_id,rule_code,points,created_by,created_at,delivery_version_id) VALUES(8,'d',1,'LEGACY_MANUAL:APPROVAL:8',0,'p','2026-10-08 12:00:01',8)");

        assertEquals(0L, service.audit(Map.of(), 0, 20).get("total"));
    }
}
