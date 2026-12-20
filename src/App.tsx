import { lazy, Suspense, useEffect, useState, type ChangeEvent, type FormEvent } from 'react'
import type { Session, SupabaseClient } from '@supabase/supabase-js'
import {
  ArrowRight, CheckCircle2, Cloud, HardDrive, KeyRound, LockKeyhole, Mail, UploadCloud,
} from 'lucide-react'
import { getSupabaseClient, isSupabaseConfigured } from './lib/supabase'
import { LocalWorkspace } from './modules/knowledge/components/LocalWorkspace'
import {
  createLocalWorkspace, importLocalBackup, listLocalWorkspaces,
  type LocalWorkspace as LocalWorkspaceInfo,
} from './modules/knowledge/services/localWorkspace'

const CloudWorkspace = lazy(() => import('./modules/knowledge/components/KnowledgeWorkspace')
  .then((module) => ({ default: module.KnowledgeWorkspace })))
const ACTIVE_LOCAL_WORKSPACE_KEY = 'zhi-xing-active-local-workspace'

function Login({ client, onCancel }: { client: SupabaseClient; onCancel: () => void }) {
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    setBusy(true)
    setError('')
    try {
      const { error: authError } = await client.auth.signInWithPassword({
        email: email.trim(),
        password,
      })
      if (authError) {
        setError(authError.message.toLowerCase().includes('invalid login credentials')
          ? '邮箱或密码不正确，请检查后重试。'
          : authError.message)
      }
    } catch {
      setError('登录请求暂时无法完成，请检查网络后重试。')
    } finally {
      setBusy(false)
    }
  }

  return <section className="auth-card">
    <div className="auth-icon"><LockKeyhole size={20}/></div>
    <p className="eyebrow">CLOUD WORKSPACE</p>
    <h2>登录云端个人空间</h2>
    <p className="muted">云端服务是可选项；本机空间无需登录即可使用。</p>
    <form onSubmit={submit}>
      <label htmlFor="email">邮箱地址</label>
      <div className="field"><Mail size={17}/><input id="email" type="email" autoComplete="username" placeholder="name@example.com" value={email} onChange={e => setEmail(e.target.value)} required /></div>
      <label htmlFor="password">登录密码</label>
      <div className="field"><KeyRound size={17}/><input id="password" type="password" autoComplete="current-password" placeholder="输入你的密码" value={password} onChange={e => setPassword(e.target.value)} minLength={6} required /></div>
      {error && <p className="error" role="alert">{error}</p>}
      <button className="primary" disabled={busy}>{busy ? '正在登录…' : '进入云端空间'} {!busy && <ArrowRight size={17}/>}</button>
    </form>
    <button type="button" className="local-cloud-cancel" onClick={onCancel}>返回本机空间入口</button>
    <div className="footnote"><LockKeyhole size={14}/>云端个人空间使用 Supabase 账号；数据由账号权限隔离。</div>
  </section>
}

export default function App() {
  const [session, setSession] = useState<Session | null>(null)
  const [loading, setLoading] = useState(false)
  const [localWorkspaceId, setLocalWorkspaceId] = useState(() => {
    try { return localStorage.getItem(ACTIVE_LOCAL_WORKSPACE_KEY) }
    catch { return null }
  })
  const [localWorkspaces, setLocalWorkspaces] = useState<LocalWorkspaceInfo[]>([])
  const [localBusy, setLocalBusy] = useState(false)
  const [localError, setLocalError] = useState('')
  const [cloudModeRequested, setCloudModeRequested] = useState(false)
  const [cloudClient, setCloudClient] = useState<SupabaseClient | null>(null)

  useEffect(() => {
    let active = true
    void listLocalWorkspaces().then((items) => {
      if (active) setLocalWorkspaces(items)
    }).catch((error) => {
      if (active) setLocalError(error instanceof Error ? error.message : '无法读取本机空间列表。')
    })
    return () => { active = false }
  }, [])

  // Supabase is initialized only after the user explicitly opens Cloud Workspace.
  // A remembered local workspace never restores a cloud session or creates a cloud client.
  useEffect(() => {
    if (!cloudModeRequested || !cloudClient || localWorkspaceId) return
    let active = true
    cloudClient.auth.getSession().then(({ data, error }) => {
      if (!active) return
      if (error) console.error('Session restore failed:', error.message)
      setSession(data.session)
      setLoading(false)
    }).catch(() => {
      if (active) {
        setSession(null)
        setLoading(false)
        setLocalError('云端会话暂时无法恢复；本机空间仍可独立使用。')
      }
    })
    const { data: { subscription } } = cloudClient.auth.onAuthStateChange((_event, next) => {
      if (!active) return
      setSession(next)
      setLoading(false)
    })
    return () => { active = false; subscription.unsubscribe() }
  }, [cloudModeRequested, cloudClient, localWorkspaceId])

  function openLocalWorkspace(workspaceId: string) {
    try {
      localStorage.setItem(ACTIVE_LOCAL_WORKSPACE_KEY, workspaceId)
      setLocalWorkspaceId(workspaceId)
      setCloudModeRequested(false)
      setCloudClient(null)
      setSession(null)
      setLoading(false)
      setLocalError('')
    } catch {
      setLocalError('无法记住本机空间入口，但本机数据仍保存在浏览器中。')
      setLocalWorkspaceId(workspaceId)
    }
  }

  async function enterNewLocalWorkspace() {
    if (localBusy) return
    setLocalBusy(true)
    setLocalError('')
    try {
      const workspace = await createLocalWorkspace()
      setLocalWorkspaces((current) => [workspace, ...current])
      openLocalWorkspace(workspace.id)
    } catch (error) {
      setLocalError(error instanceof Error ? error.message : '无法创建本机空间。')
    } finally {
      setLocalBusy(false)
    }
  }

  async function importLocalWorkspace(event: ChangeEvent<HTMLInputElement>) {
    const file = event.currentTarget.files?.[0]
    event.currentTarget.value = ''
    if (!file || localBusy) return
    setLocalBusy(true)
    setLocalError('')
    try {
      const workspace = await importLocalBackup(file)
      setLocalWorkspaces((current) => [workspace, ...current.filter((item) => item.id !== workspace.id)])
      openLocalWorkspace(workspace.id)
    } catch (error) {
      setLocalError(error instanceof Error ? error.message : '本机导入失败。')
    } finally {
      setLocalBusy(false)
    }
  }

  function exitLocalWorkspace() {
    try { localStorage.removeItem(ACTIVE_LOCAL_WORKSPACE_KEY) } catch { /* The IndexedDB workspace remains available from the landing page. */ }
    setLocalWorkspaceId(null)
    setLoading(false)
  }

  function enterCloudWorkspace() {
    if (!isSupabaseConfigured) {
      setLocalError('当前版本尚未配置 Supabase。可以直接创建本机空间。')
      return
    }
    try {
      const client = getSupabaseClient()
      if (!client) throw new Error('无法初始化云端客户端。')
      setLocalError('')
      setSession(null)
      setLoading(true)
      setCloudClient(client)
      setCloudModeRequested(true)
    } catch (error) {
      setLoading(false)
      setLocalError(error instanceof Error ? error.message : '无法连接云端服务。')
    }
  }

  function cancelCloudMode() {
    setCloudModeRequested(false)
    setCloudClient(null)
    setSession(null)
    setLoading(false)
  }

  return <div className="app">
    {localWorkspaceId
      ? <LocalWorkspace workspaceId={localWorkspaceId} onExit={exitLocalWorkspace}/>
      : loading ? <div className="loading"><span>知</span><p>正在准备云端空间…</p></div> :
        session && cloudClient ? <Suspense fallback={<div className="loading"><span>知</span><p>正在准备云端工作区…</p></div>}>
          <CloudWorkspace client={cloudClient} session={session}/>
        </Suspense> :
        <main className="landing">
          <header className="topbar"><a className="brand" href="#home"><span className="brand-mark">知</span><span><b>知行</b><small>PERSONAL WORKSPACE</small></span></a><span className="private"><i/>PRIVATE BY DESIGN</span></header>
          <section className="hero">
            <div className="hero-copy"><p className="eyebrow">A SPACE TO THINK & DO</p><h1>让知识有序，<br/><em>让行动发生。</em></h1><p className="muted description">你的个人知识与信息管理空间。记录灵感、整理经验，让每一次思考都能成为下一步行动的起点。</p><div className="points"><span><CheckCircle2 size={16}/>PC 与手机浏览器访问</span><span><CheckCircle2 size={16}/>本机独立保存，云端可选同步</span></div></div>
            <div className="hero-aside">
              {cloudModeRequested && cloudClient
                ? <Login client={cloudClient} onCancel={cancelCloudMode}/>
                : isSupabaseConfigured
                  ? <section className="auth-card local-cloud-card">
                      <div className="auth-icon"><Cloud size={20}/></div>
                      <p className="eyebrow">OPTIONAL CLOUD WORKSPACE</p>
                      <h2>云端空间</h2>
                      <p className="muted">通过 Supabase 账号在多设备间访问云端数据。选择后才会初始化云端连接。</p>
                      <button type="button" className="primary" onClick={enterCloudWorkspace}>打开云端空间 <ArrowRight size={17}/></button>
                    </section>
                  : <section className="notice"><div className="auth-icon"><Cloud size={20}/></div><h2>云端服务尚未连接</h2><p>本机空间不需要配置云端服务，也可以独立创建和使用。</p><p className="notice-foot">配置 Supabase 后，可启用独立的云端个人空间。</p></section>}
              <section className="local-entry-card">
                <div className="local-entry-icon"><HardDrive size={19}/></div>
                <p className="eyebrow">LOCAL-FIRST WORKSPACE</p>
                <h2>本机独立使用</h2>
                <p>笔记、日常记录与附件保存在当前设备。创建后无需登录，也不依赖网络。</p>
                <button type="button" className="local-entry-primary" onClick={() => void enterNewLocalWorkspace()} disabled={localBusy}>
                  <HardDrive size={16}/>{localBusy ? '正在准备…' : '创建本机空间'}
                </button>
                <label className="local-entry-import">
                  <UploadCloud size={16}/><span>{localBusy ? '正在导入…' : '导入现有知行 ZIP 备份'}</span>
                  <input type="file" accept=".zip,application/zip" disabled={localBusy} onChange={(event) => void importLocalWorkspace(event)}/>
                </label>
                {localError && <p className="local-entry-error" role="alert">{localError}</p>}
                <small>本机空间与云端账号相互独立。可将完整 ZIP 备份导入本机。</small>
                {localWorkspaces.length > 0 && <div className="local-entry-existing">
                  <strong>已有本机空间</strong>
                  {localWorkspaces.map((workspace) => <button key={workspace.id} type="button" disabled={localBusy} onClick={() => openLocalWorkspace(workspace.id)}>
                    <HardDrive size={13}/><span>{workspace.name}</span><small>{new Date(workspace.updated_at).toLocaleDateString('zh-CN')}</small>
                  </button>)}
                </div>}
              </section>
            </div>
          </section>
          <footer>知行 · PERSONAL KNOWLEDGE SPACE <span>持续沉淀，知行合一。</span></footer>
        </main>}
  </div>
}
