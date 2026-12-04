package com.emie.designpm.feishu.service;

import java.util.List;

/** 已通过飞书事件认证、可进入素材收件箱的最小消息。 */
public record FeishuMaterialMessage(String messageId, String senderOpenId, String text, List<String> imageKeys) {
    public FeishuMaterialMessage {
        imageKeys = List.copyOf(imageKeys);
    }
}
