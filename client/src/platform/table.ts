/**
 * 表格出口（主线默认本地实现）。
 *
 * 默认直接依赖 antd Table —— 平台子模块本身也只是 `export { Table } from 'antd'`，
 * 两侧语义等价，因此这里不需要平台包也能工作。
 */
export {
  Table,
  type TableColumnType,
  type TableColumnsType,
  type TableProps,
} from './local/table';
