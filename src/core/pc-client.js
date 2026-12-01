// 浏览器端 PC 受控工具客户端：只保存用户主动导入的本机连接预设，不自动发现或执行。
import { makeRequest, PC_SCHEMA } from './pc-tools.js';
const KEY = 'lh.pc.connection';
const clean = x => ({ schema: 'lh-pc-connection/1', url: String(x.url || '').replace(/\/$/, ''), token: String(x.token || ''), origin: String(x.origin || '') });
export function loadPcConnection() { try { const x = JSON.parse(localStorage.getItem(KEY) || 'null'); return x?.schema === 'lh-pc-connection/1' && x.url && x.token ? clean(x) : null; } catch { return null; } }
export function savePcConnection(x) { const c = clean(x); if (!/^http:\/\/127\.0\.0\.1:\d+$/.test(c.url) || !c.token || !/^https?:\/\//.test(c.origin)) throw new Error('只接受本机 PC 服务连接预设'); localStorage.setItem(KEY, JSON.stringify(c)); return c; }
export function clearPcConnection() { localStorage.removeItem(KEY); }
async function post(path, value) { const c = loadPcConnection(); if (!c) throw new Error('还没有导入本机 PC 服务预设'); const r = await fetch(c.url + path, { method: 'POST', headers: { authorization: `Bearer ${c.token}`, 'content-type': 'application/json' }, body: JSON.stringify(value), cache: 'no-store' }); let j = {}; try { j = await r.json(); } catch {} if (!r.ok || j.status === 'error' || j.status === 'denied') throw new Error(j.error || `PC 服务请求失败（${r.status}）`); return j; }
let grants = { 'project-read': null, 'command-execute': null };
export const currentPcGrant = kind => grants[kind] || null;
export const pcStatus = async () => { const j = await post('/v1/pc/control', { action: 'status' }); const rows = Array.isArray(j.data?.grants) ? j.data.grants : []; for (const kind of Object.keys(grants)) grants[kind] = rows.find(x => x.kind === kind) || null; return j; };
export const pcGrant = async kind => { const j = await post('/v1/pc/control', { action: 'grant', kind, confirmed: true }); if (grants[kind] !== undefined) grants[kind] = j.data || null; return j; };
export const pcRevoke = async () => { const j = await post('/v1/pc/control', { action: 'revoke' }); grants = { 'project-read': null, 'command-execute': null }; return j; };
export async function pcRequest({ requestId = `r${Date.now()}`, tool, grant, args = {} }) { if (!grant?.grantId) throw new Error('需要先明确授权此项 PC 能力'); return post('/v1/pc', makeRequest({ requestId, tool, grantId: grant.grantId, epoch: grant.epoch, args })); }
export async function pcPreview({ commandId, path = '.', grant }) { return pcRequest({ tool: 'command.preview', grant, args: { commandId, path } }); }
export async function pcExecute({ commandId, path = '.', previewId, grant }) { return pcRequest({ tool: 'command.execute', grant, args: { commandId, path, previewId } }); }
export async function pcList({ path = '.', grant }) { return pcRequest({ tool: 'project.list', grant, args: { path } }); }
export async function pcRead({ path, maxBytes = 200000, grant }) { return pcRequest({ tool: 'project.read', grant, args: { path, maxBytes } }); }
