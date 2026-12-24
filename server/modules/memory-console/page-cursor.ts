/** 游标分页位置：与列表排序 (createdAt DESC, id DESC) 严格同序 */
export interface PageCursor {
  createdAt: string;
  id: string;
}
