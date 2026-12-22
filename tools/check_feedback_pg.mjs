// Optional isolated test dependency: npm install --prefix /tmp/lh-feedback-pgcheck @electric-sql/pglite@0.5.16
// PGLITE_MODULE may point to that installation's dist/index.js. No project dependency changes.
const { PGlite } = await import(process.env.PGLITE_MODULE || '@electric-sql/pglite');
import {readFileSync} from 'node:fs';
import assert from 'node:assert/strict';
const db = new PGlite();
await db.exec(`create role anon; create role authenticated; create schema auth;
create table auth.users(id varchar(64) primary key, email text, email_verified boolean, created_at timestamptz not null,
  project text, register_info jsonb, updated_at timestamptz, status smallint, phone_number text, username text,
  password_updated_at timestamptz, providers jsonb, last_login timestamptz);
create table auth.identity(sub text);
create table auth.audit_log_entries(user_id text, project text, client_id text, created_at timestamptz, action smallint, meta jsonb);
insert into auth.users values ('admin','owner@example.test',null,'2026-12-01T00:00Z'),
  ('A','a@example.test',true,'2026-12-01T00:00Z'),('B','b@example.test',true,'2026-12-01T00:00Z');
create function auth.uid() returns varchar language sql stable as $$ select nullif(current_setting('test.uid',true),'')::varchar $$;
grant usage on schema auth to authenticated, anon; grant execute on function auth.uid() to authenticated, anon;`);
const sql=readFileSync(new URL('../cloudbase/agent-feedback.sql', import.meta.url),'utf8');
// Old installations must not silently elect the first existing grant or discard any row.
await db.exec(`create table public.agent_feedback_admins(user_id varchar(64) primary key, granted_at timestamptz default clock_timestamp());
  insert into public.agent_feedback_admins(user_id) values ('legacy1'), ('legacy2')`);
for (const n of [2,1]) {
  await assert.rejects(db.exec(sql), /ADMIN_BINDING_REVIEW_REQUIRED/);
  await db.exec('rollback');
  assert.equal((await db.query('select count(*)::int as n from public.agent_feedback_admins')).rows[0].n,n);
  await db.query('delete from public.agent_feedback_admins where user_id=$1',['legacy'+n]);
}
await db.exec('drop table public.agent_feedback_admins');
await db.exec(sql); await db.exec(sql);
console.log('PG migration and rerun OK');
const user = async id => db.exec(`reset role; select set_config('test.uid','${id}',false); set role authenticated;`);
const fails=async(query,pattern)=>{await assert.rejects(db.query(query),pattern);};
await user(''); await fails('select public.agent_feedback_list()',/AUTH_REQUIRED/);
await db.exec('reset role; set role anon'); await fails('select public.agent_feedback_list()',/permission denied/);
await fails('select public.agent_feedback_access()',/permission denied/);
const access = async () => (await db.query('select public.agent_feedback_access() as allowed')).rows[0].allowed;
await user('A');
assert.equal(await access(),false);
for(const t of ['agent_feedback','agent_feedback_admins','agent_release_candidates','agent_release_audit']){
 await fails(`select * from public.${t}`,/permission denied/);
 await fails(`delete from public.${t}`,/permission denied/);
 await fails(`insert into public.${t} default values`,/permission denied/);
}
await fails('select public.agent_feedback_admin_list()',/ADMIN_REQUIRED/);
await fails(`select public.agent_release_advance('c','evaluate','{"evaluation":{"passed":true}}')`,/ADMIN_REQUIRED/);
const payload={schema:'lh-quality-feedback/1',id:'q1',sessionId:'s1',spec:'v1',at:1,fields:['note'],material:{note:'safe'},consent:{confirmed:true,previewId:'q1',fields:['note']}};
const call = async (p) => db.query('select public.agent_feedback_submit($1::jsonb)',[JSON.stringify(p)]);
await call(payload);
for(const p of [{...payload,id:'q2',media:'oops'}, {...payload,consent:{...payload.consent,confirmed:false}}, {...payload,material:{note:'data:image/png;base64,AA'}}, {...payload,material:{note:'x'.repeat(601)}}, {...payload,fields:['note','note']}, {...payload,material:{note:'x',audio:'oops'}}]) await assert.rejects(call(p));
await user('B'); assert.equal((await db.query('select public.agent_feedback_list() as r')).rows[0].r.feedback.length,0);
await fails(`select public.agent_feedback_delete('q1')`,/FEEDBACK_NOT_FOUND/);
const grant = (uid='admin',email='owner@example.test',created='2026-12-01T00:00Z') =>
  db.query('insert into public.agent_feedback_admins(user_id,bound_email,registered_at) values ($1,$2,$3)',[uid,email,created]);
const denied = async id => { await user(id); await fails('select public.agent_feedback_admin_list()',/ADMIN_REQUIRED/); };
await assert.rejects(grant(), /permission denied/);
await db.exec('reset role');
await assert.rejects(grant(), /ADMIN_IDENTITY_NOT_VERIFIED/);
await db.exec(`update auth.users set email_verified=false where id='admin'`);
await assert.rejects(grant(), /ADMIN_IDENTITY_NOT_VERIFIED/);
await db.exec(`update auth.users set email_verified=true where id='admin'`);
await assert.rejects(grant('A'), /ADMIN_IDENTITY_NOT_VERIFIED/);
await assert.rejects(grant('admin','owner@example.test','2026-12-01T00:01Z'), /ADMIN_IDENTITY_NOT_VERIFIED/);
const duplicate=`insert into auth.users values ('duplicate',' OWNER@example.test ',false,'2026-12-02T00:00Z')`;
await db.exec(duplicate);
await assert.rejects(grant(), /ADMIN_IDENTITY_NOT_VERIFIED/);
await db.exec(`delete from auth.users where id='duplicate'`);
await grant(); await db.exec(sql);
await assert.rejects(grant('A','a@example.test'), /unique constraint/);
await fails(`update public.agent_feedback_admins set user_id='A'`, /ADMIN_REVOKE_FIRST/);
await denied('A'); await denied('B');
await db.exec('reset role; '+duplicate);
await denied('admin'); await denied('duplicate');
await db.exec(`reset role; delete from auth.users where id='duplicate'`);
for (const mutation of ["email_verified=null", "email_verified=false", "email='changed@example.test'", "created_at='2026-12-01T00:01Z'"]) {
  await db.exec(`reset role; update auth.users set ${mutation} where id='admin'`);
  await denied('admin');
  await db.exec(`reset role; update auth.users set email_verified=true,email='owner@example.test',created_at='2026-12-01T00:00Z' where id='admin'`);
}
await user('admin');
assert.equal(await access(),true);
assert.equal((await db.query('select public.agent_feedback_admin_list() as r')).rows[0].r.feedback.length,1);
await fails(`select public.agent_feedback_delete('q1')`,/FEEDBACK_NOT_FOUND/);
await db.query(`select public.agent_feedback_review('q1','reviewed')`);
await user('A');
const reviewed = (await db.query('select public.agent_feedback_list() as r')).rows[0].r.feedback[0];
assert.equal(reviewed.status,'reviewed'); assert.ok(!('reviewed_by' in reviewed) && !('owner_id' in reviewed));
await user('admin');
await fails(`select public.agent_release_advance('c','evaluate','{"evaluation":{"passed":true}}')`,/EVALUATOR_NOT_CONFIGURED/);
await fails(`select public.agent_release_advance('c','approve','{}')`,/TRUSTED_EVALUATION_REQUIRED/);
const c={schema:'lh-agent-release/1',id:'c',spec:'v1',modelRevision:'m1',summary:'safe',state:'candidate',evaluation:null,rollout:0,history:[{action:'candidate',at:1}],productionCredentials:false};
await db.query('select public.agent_release_candidate($1::jsonb)',[JSON.stringify(c)]);
await assert.rejects(db.query('select public.agent_release_candidate($1::jsonb)',[JSON.stringify({...c,id:'bad',state:'approved',evaluation:{passed:true}})]));
await fails(`select public.agent_release_advance('c','review','{"evaluation":{"passed":true}}')`,/UNTRUSTED_EVALUATION_OR_OPTIONS/);
await db.query(`select public.agent_release_advance('c','review','{"at":1}')`);
await db.query(`select public.agent_release_advance('c','reject','{}')`);
await user('A'); await db.query(`select public.agent_feedback_delete('q1')`);
await db.exec('reset role');
assert.equal((await db.query(`select count(*)::int as n from public.agent_release_audit`)).rows[0].n,3);
await db.exec(`delete from public.agent_feedback_admins where user_id='admin'`);
await denied('admin');
await fails('select public.agent_release_list()',/ADMIN_REQUIRED/);
await db.query('select public.agent_feedback_list()');
assert.equal(await access(),false);
await db.exec(`reset role; update auth.users set email_verified=null, project='fixture', register_info='{"client_id":"fixture"}',
  updated_at=created_at,last_login=created_at+interval '1 second' where id='admin'`);
const attest = () => db.query(`insert into public.agent_feedback_admins(user_id,bound_email,registered_at,signup_project,signup_event_at)
  values ('admin','owner@example.test','2026-12-01T00:00Z','fixture','2026-12-01T00:00:01Z')`);
await assert.rejects(attest(),/ADMIN_SIGNUP_NOT_CONFIRMED/);
await db.exec(`insert into auth.audit_log_entries values ('admin','fixture','other','2026-12-01T00:00:01Z',5,'{"from":"SignUp"}')`);
await assert.rejects(attest(),/ADMIN_SIGNUP_NOT_CONFIRMED/);
await db.exec(`update auth.audit_log_entries set client_id='fixture'`);
await assert.rejects(grant(),/ADMIN_IDENTITY_NOT_VERIFIED/);
await user('admin'); await assert.rejects(attest(),/permission denied/);
await db.exec('reset role'); await attest(); await db.exec('delete from auth.audit_log_entries');
await user('admin'); assert.equal(await access(),true);
await db.exec(`reset role; update auth.users set email_verified=false where id='admin'`);
await denied('admin'); assert.equal(await access(),false);
await db.exec(`reset role; update auth.users set email_verified=null,updated_at=created_at+interval '1 day' where id='admin'`);
await denied('admin'); assert.equal(await access(),false);
console.log('PG owner attestation, missing audit, wrong project, expiry, explicit false and change checks OK');
console.log('PG singleton: legacy rollback, null/false verification, identity mismatch, duplicates, concurrent-safe unique index, revalidation and revocation OK');
console.log('PG simulated auth, anonymous/owner/admin boundaries, direct read/delete denies, payload rejection, candidate anti-escalation, fail-closed eval/approve, audit and owner deletion OK');
await db.close();
