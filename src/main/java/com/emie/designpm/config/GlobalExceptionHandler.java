package com.emie.designpm.config;

import jakarta.servlet.http.HttpServletRequest;
import java.util.LinkedHashMap;
import java.util.Map;
import java.util.UUID;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.dao.DataAccessException;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.http.converter.HttpMessageNotReadableException;
import org.springframework.web.bind.annotation.ExceptionHandler;
import org.springframework.web.bind.annotation.RestControllerAdvice;
import org.springframework.web.context.request.async.AsyncRequestTimeoutException;
import org.springframework.web.multipart.MaxUploadSizeExceededException;
import org.springframework.web.server.ResponseStatusException;
import org.springframework.web.servlet.resource.NoResourceFoundException;

/** 统一系统异常边界：记录完整堆栈，向客户端返回稳定且不泄露内部实现的错误结构。 */
@RestControllerAdvice
public class GlobalExceptionHandler {
    private static final Logger log = LoggerFactory.getLogger(GlobalExceptionHandler.class);

    @ExceptionHandler(IllegalArgumentException.class)
    public ResponseEntity<Map<String, Object>> handleBadRequest(
            IllegalArgumentException ex, HttpServletRequest request) {
        String traceId = traceId();
        log.warn("请求参数不合法 traceId={} path={} detail={}", traceId, request.getRequestURI(), ex.getMessage());
        return response(HttpStatus.BAD_REQUEST, "请求参数不合法，请检查输入", null, traceId);
    }

    /**
     * 请求体反序列化失败（JSON 格式错、字段类型对不上，例如把 sortOrder 传成非数字字符串）。
     * 之前没有这条，会一路跌到下面 handleUnexpected 变成 500——客户端明明是自己传错东西，
     * 却收到「系统处理失败」，还掩盖了真正的系统错误。
     */
    @ExceptionHandler(HttpMessageNotReadableException.class)
    public ResponseEntity<Map<String, Object>> handleUnreadableBody(
            HttpMessageNotReadableException ex, HttpServletRequest request) {
        String traceId = traceId();
        log.warn("请求体解析失败 traceId={} path={} detail={}", traceId, request.getRequestURI(), ex.getMessage());
        return response(HttpStatus.BAD_REQUEST, "请求体格式不正确，请检查输入", null, traceId);
    }

    @ExceptionHandler(java.time.format.DateTimeParseException.class)
    public ResponseEntity<Map<String, Object>> handleBadDateTime(
            java.time.format.DateTimeParseException ex, HttpServletRequest request) {
        String traceId = traceId();
        log.warn("日期时间格式错误 traceId={} path={} detail={}", traceId, request.getRequestURI(), ex.getMessage());
        return response(HttpStatus.BAD_REQUEST, "日期或时间格式不正确，请检查输入", null, traceId);
    }

    @ExceptionHandler(DataAccessException.class)
    public ResponseEntity<Map<String, Object>> handleDataAccess(DataAccessException ex, HttpServletRequest request) {
        String traceId = traceId();
        log.error("数据库访问失败 traceId={} path={}", traceId, request.getRequestURI(), ex);
        return response(HttpStatus.SERVICE_UNAVAILABLE, "系统暂时繁忙，请稍后重试", null, traceId);
    }

    @ExceptionHandler(AsyncRequestTimeoutException.class)
    public ResponseEntity<Map<String, Object>> handleAsyncTimeout() {
        return ResponseEntity.noContent().build();
    }

    @ExceptionHandler(MaxUploadSizeExceededException.class)
    public ResponseEntity<Map<String, Object>> handleUploadTooLarge() {
        return response(HttpStatus.PAYLOAD_TOO_LARGE, "上传内容超过大小限制，请减小文件后重试", null, traceId());
    }

    /** Preserve deliberate HTTP status responses (for example, unauthenticated API calls). */
    @ExceptionHandler(ResponseStatusException.class)
    public ResponseEntity<Map<String, Object>> handleResponseStatus(
            ResponseStatusException ex, HttpServletRequest request) {
        String traceId = traceId();
        log.warn("请求返回状态码 traceId={} path={} status={}", traceId, request.getRequestURI(), ex.getStatusCode());
        String message = ex.getReason() == null || ex.getReason().isBlank() ? "请求无法完成" : ex.getReason();
        return response(HttpStatus.valueOf(ex.getStatusCode().value()), message, null, traceId);
    }

    @ExceptionHandler(NoResourceFoundException.class)
    public ResponseEntity<Map<String, Object>> handleMissingResource(
            NoResourceFoundException ex, HttpServletRequest request) {
        String traceId = traceId();
        log.debug("资源不存在 traceId={} path={}", traceId, request.getRequestURI());
        return response(HttpStatus.NOT_FOUND, "请求的资源不存在", null, traceId);
    }

    @ExceptionHandler(Exception.class)
    public ResponseEntity<Map<String, Object>> handleUnexpected(Exception ex, HttpServletRequest request) {
        String traceId = traceId();
        log.error("未处理系统异常 traceId={} path={}", traceId, request.getRequestURI(), ex);
        return response(HttpStatus.INTERNAL_SERVER_ERROR, "系统处理失败，请稍后重试", null, traceId);
    }

    private ResponseEntity<Map<String, Object>> response(
            HttpStatus status, String error, String detail, String traceId) {
        Map<String, Object> body = new LinkedHashMap<>();
        body.put("error", error);
        if (detail != null && !detail.isBlank()) body.put("message", detail);
        if (traceId != null) body.put("traceId", traceId);
        return ResponseEntity.status(status).body(body);
    }

    private String traceId() {
        return UUID.randomUUID().toString().replace("-", "").substring(0, 16);
    }
}
