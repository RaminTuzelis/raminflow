const attachmentDraftPathPattern =
  /^order-attachments\/drafts\/[1-9]\d{0,9}\/[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;

export function orderAttachmentDraftPrefix(userId: number) {
  return `order-attachments/drafts/${userId}/`;
}

export function isOrderAttachmentDraftPath(pathname: string) {
  return attachmentDraftPathPattern.test(pathname);
}
