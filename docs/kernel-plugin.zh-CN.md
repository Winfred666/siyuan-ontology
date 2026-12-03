# SiYuan 平台适配层

前端和 Kernel 插件生命周期相互独立。平台 SDK、存储、HTTP 和 RPC 限定在 `src/front_adapter/siyuan/` 和 `src/back_adapter/siyuan/`。业务和画布只消费独立语义接口。

接口、职责和仍保留的摘录服务见 [SiYuan adapters](kernel-plugin.md)。旧示例面板已移除。
