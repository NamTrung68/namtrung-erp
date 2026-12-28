import { stripVN } from './format';
/** Bỏ dấu, chữ thường, chỉ giữ chữ + số, gộp khoảng trắng (như app.norm_text trên máy chủ) */
export const norm = (s: any): string => stripVN(String(s ?? '')).toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
