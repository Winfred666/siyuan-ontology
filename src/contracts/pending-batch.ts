import { z } from "zod/v4";
export const PendingId = z.string().regex(/^[\w-]+$/), TargetId = z.string().regex(/^\d{14}-[a-z0-9]{7}$/);
export const AgentUri = z.string().regex(/^[a-z][a-z\d+.-]*:(?:\/\/)?[^/\\?#\s]\S*$/i)
    .pipe(z.url({ protocol: /^(?!(?:javascript|data|vbscript)$)/i })).describe("Real session, issue, thread or run URI from the outer agent host. Never invent one.");
export const SiYuanProtocol = z.literal("siyuan:");
export const AgentOntologyDocUri = z.templateLiteral([SiYuanProtocol.value, "//blocks/", TargetId])
    .describe(`Existing SiYuan document for the source agent or platform: ${SiYuanProtocol.value}//blocks/<document-id>. Never infer it from the session link.`);
export const BatchReason = z.string().regex(/^[^\r\n\v\f\u0085\u2028\u2029]*$/, "Use one line.").trim().min(1)
    .refine(text => [...text].length <= 50, "Use at most 50 Unicode characters.").describe("One short sentence explaining why, at most 50 Unicode characters after trimming.");

export const MoveDocument = z.strictObject({ action: z.literal("move_document"), id: TargetId, destination_id: TargetId.describe("New parent document or notebook.") });
export const DeleteDocument = z.strictObject({ action: z.literal("delete_document"), id: TargetId });
export const MarkdownWrite = z.strictObject({ markdown: z.string(), block_limit: z.int().optional().describe("Advisory block count limit; zero disables it.") });
export const WriteOperation = z.discriminatedUnion("action", [
    MarkdownWrite.extend({ action: z.enum(["append", "prepend"]), parentID: TargetId.describe("Parent block or document for the new children.") }),
    MarkdownWrite.extend({ action: z.literal("insert"), previousID: TargetId.describe("Insert immediately after this sibling block.") }),
    MarkdownWrite.extend({ action: z.literal("update"), id: TargetId.describe("Leaf block to replace with the complete Markdown.") }),
    z.strictObject({ action: z.literal("delete"), id: TargetId.describe("Leaf block to delete, not a document.") }),
    MarkdownWrite.extend({ action: z.literal("create_node"), notebook: TargetId, path: z.string().min(1),
        type: z.string().optional().pipe(z.string().trim().min(1).prefault("")).describe("Required bare type name, e.g. project."),
        near: TargetId.describe("Sibling document for canvas placement."), side: z.enum(["right", "below", "left", "above"]).optional(), gap: z.number().nonnegative().optional(),
    }).check(({ value, issues }) => issues.forEach(({ path, input }, i) => {
        if (path?.[0] === "type") issues[i] = { code: "custom", path, input, message: `create_node near ${value.near}: type must be nonblank, e.g. project.` };
    })),
    MoveDocument, DeleteDocument,
]);
export const WriteBatch = z.strictObject({
    agent_uri: AgentUri, agent_ontology_doc_uri: AgentOntologyDocUri, reason: BatchReason,
    operations: z.array(WriteOperation).min(1).describe("Document moves and deletions execute immediately. Confirm acknowledges them; Reject cannot undo them."),
    batch_id: PendingId.optional().describe("Continue an open batch; omit to start one."),
});
export type WriteBatch = z.infer<typeof WriteBatch>;

export const PendingBatchLink = z.strictObject({ batch_id: PendingId, batch_uri: z.templateLiteral([SiYuanProtocol.value, "//plugins/ontology/pending?batch=", PendingId]) })
    .refine(({ batch_id, batch_uri }) => batch_uri.endsWith(`=${batch_id}`), "Batch link must match batch_id.");
export const AffectedBlocks = z.array(TargetId).min(1).describe("Affected block IDs, not placement anchors. Document moves and deletions execute immediately. Confirm acknowledges them; Reject cannot undo them. Only the root ID is returned for these actions.");
export const WriteBatchResult = PendingBatchLink.safeExtend({ results: z.array(z.discriminatedUnion("status", [
    z.strictObject({ status: z.enum(["applied", "staged"]), block_ids: AffectedBlocks, item_ids: z.array(PendingId).describe("Pending review item IDs.") }),
    z.strictObject({ status: z.literal("failed"), error: z.string().min(1) }),
])).min(1).describe("One result per operation, in request order.") });
export type WriteBatchResult = z.infer<typeof WriteBatchResult>;

export const PendingTarget = z.discriminatedUnion("action", [
    z.strictObject({ action: z.enum(["new_block", "edit_block", "delete_block"]), id: TargetId }),
    z.strictObject({ action: z.literal("new_document"), id: TargetId, descendant_ids: z.array(TargetId) }),
    MoveDocument.extend({ descendant_ids: z.array(TargetId) }), DeleteDocument.extend({ descendant_ids: z.array(TargetId) }),
]);
export const PendingItem = z.strictObject({
    item_id: PendingId.describe("Identifies this edit, never reused for a replacement."), target: PendingTarget,
    decision: z.discriminatedUnion("status", [
        z.strictObject({ status: z.literal("pending"), error: z.string().optional() }),
        z.strictObject({ status: z.enum(["accepted", "rejected"]) }),
        z.strictObject({ status: z.literal("superseded"), superseded_by: z.strictObject({ batch_id: PendingId, item_id: PendingId }) }),
    ]),
});
export type PendingItem = z.infer<typeof PendingItem>;
export const PendingBatch = PendingBatchLink.safeExtend({ agent_uri: AgentUri, agent_ontology_doc_uri: AgentOntologyDocUri.optional(), reason: BatchReason, items: z.array(PendingItem) });
export type PendingBatch = z.infer<typeof PendingBatch>;
export const PendingDecision = z.strictObject({ batch_id: PendingId, item_ids: z.array(PendingId).min(1), decision: z.enum(["accept", "reject"]) });
export type PendingDecision = z.infer<typeof PendingDecision>;
