// 独立显式配置，不连接旧私人feedback文档，不接受前端admin开关作为权限。
import { rest, signedIn } from '../store/cloud.js';
import { authorizeQualityFeedback } from '../core/learning-session.js';
let enabled = false;
let dashboardEnabled = false;
let usageEnabled = false;
export function setupFeedback(config = {}) {
  const cloudbase = config.backend === 'cloudbase' || (!config.backend && !!config.cloudbaseEnv);
  enabled = config.agentFeedbackEnabled === true && cloudbase;
  // Existing platform ledger is read-only and does not require enabling new collection.
  usageEnabled = enabled && config.adminUsageV1 === true;
  dashboardEnabled = enabled && config.adminDashboardV1 === true;
}
export const qualityFeedbackAvailable = () => enabled;
export const adminDashboardAvailable = () => dashboardEnabled;
export const adminUsageAvailable = () => usageEnabled;
async function rpc(name, args = {}) {
  if (!enabled) throw Object.assign(new Error('质量反馈后台尚未配置或启用'), { code: 'FEEDBACK_DISABLED' });
  if (!signedIn()) throw Object.assign(new Error('请先登录'), { code: 'AUTH_REQUIRED' });
  return rest('/rpc/' + name, { method: 'POST', body: JSON.stringify(args), redirect: 'error', cache: 'no-store', signal: AbortSignal.timeout(15000) });
}
export const canReviewFeedback = async () => enabled && signedIn() && (await rpc('agent_feedback_access')) === true;
export function submitQualityFeedback(payload, aggregateConsent = false) {
  // 仅已明确批准的预览可提交；服务器再次校验白名单与授权。
  const safe = authorizeQualityFeedback(payload, payload?.consent);
  // 保持旧后台上的普通反馈可用；显式统计同意走独立的新签名，失败时绝不降级丢失同意字段。
  if (aggregateConsent === true && !dashboardEnabled) throw Object.assign(new Error('匿名汇总授权功能尚未获准启用'), { code: 'AGGREGATE_DISABLED' });
  return aggregateConsent === true
    ? rpc('agent_feedback_submit', { p_payload: safe, p_aggregate_consent: true })
    : rpc('agent_feedback_submit', { p_payload: safe });
}
export const listQualityFeedback = () => rpc('agent_feedback_list');
export const deleteQualityFeedback = id => rpc('agent_feedback_delete', { p_id: id });
export const revokeAggregateConsent = id => dashboardEnabled ? rpc('agent_feedback_revoke_aggregate', { p_id: id }) : Promise.reject(Object.assign(new Error('匿名汇总授权功能未启用'), { code: 'AGGREGATE_DISABLED' }));
export const listAdminFeedback = () => rpc('agent_feedback_admin_list');
export const reviewQualityFeedback = (id, status) => rpc('agent_feedback_review', { p_id: id, p_status: status });
export const listReleaseCandidates = () => rpc('agent_release_list');
export const listAdminUsage = days => usageEnabled ? rpc('agent_admin_usage', { p_days: Math.max(1, Math.min(90, Number(days) || 30)) }) : Promise.reject(Object.assign(new Error('用量汇总尚未启用'), { code: 'USAGE_DISABLED' }));
export const runFeedbackBrief = () => dashboardEnabled ? rpc('agent_feedback_brief', { p_days: 30 }) : Promise.reject(Object.assign(new Error('反馈分析尚未获准启用'), { code: 'DASHBOARD_DISABLED' }));
export const recordActivePage = page => dashboardEnabled && signedIn()
  ? rpc('agent_activity_record', { p_page: String(page || 'other') }).catch(() => null)
  : Promise.resolve(null);
export const listAdminActivity = days => dashboardEnabled ? rpc('agent_admin_activity', { p_days: Math.max(1, Math.min(90, Number(days) || 30)) }) : Promise.reject(Object.assign(new Error('活跃数据接口尚未获准启用'), { code: 'DASHBOARD_DISABLED' }));
export const submitReleaseCandidate = candidate => rpc('agent_release_candidate', { p_candidate: candidate });
export const advanceRelease = (id, action, options = {}) => rpc('agent_release_advance', { p_id: id, p_action: action, p_options: { at: options.at, evaluation: options.evaluation, rollout: options.rollout, previousReleaseId: options.previousReleaseId } });
