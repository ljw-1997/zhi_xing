import { useEffect, useState, type ChangeEvent, type FormEvent } from 'react'
import type { Session, SupabaseClient } from '@supabase/supabase-js'
import {
  ArrowRight, CheckCircle2, Cloud, HardDrive, KeyRound, LockKeyhole, Mail, UploadCloud,
} from 'lucide-react'
import { isSupabaseConfigured, supabase } from './lib/supabase'
import { KnowledgeWorkspace } from './modules/knowledge/components/KnowledgeWorkspace'
import { LocalWorkspace } from './modules/knowledge/components/LocalWorkspace'
import { createLocalWorkspace, importLocalBackup } from './modules/knowledge/services/localWorkspace'

const ACTIVE_LOCAL_WORKSPACE_KEY = 'zhi-xing-active-local-workspace'

function Login({ client }: { client: SupabaseClient }) {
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
    <p className="eyebrow">PRIVATE WORKSPACE</p>
    <h2>登录你的个人空间</h2>
    <p className="muted">使用已创建的个人账号继续。</p>
    <form onSubmit={submit}>
      <label htmlFor="email">邮箱地址</label>
      <div className="field"><Mail size={17}/><input id="email" type="email" autoComplete="username" placeholder="name@example.com" value={email} onChange={e => setEmail(e.target.value)} required /></div>
      <label htmlFor="password">登录密码</label>
      <div className="field"><KeyRound size={17}/><input id="password" type="password" autoComplete="current-password" placeholder="输入你的密码" value={password} onChange={e => setPassword(e.target.value)} minLength={6} required /></div>
      {error && <p className="error" role="alert">{error}</p>}
      <button className="primary" disabled={busy}>{busy ? '正在登录…' : '进入个人空间'} {!busy && <ArrowRight size={17}/>}</button>
    </form>
    <div className="footnote"><LockKeyhole size={14}/>个人空间不开放公开注册，账号由项目所有者在 Supabase 中创建。</div>
  </section>
}

export default function App() {
  const [session, setSession] = useState<Session | null>(null)
  const [loading, setLoading] = useState(true)
  const [localWorkspaceId, setLocalWorkspaceId] = useState(() => {
    try { return localStorage.getItem(ACTIVE_LOCAL_WORKSPACE_KEY) }
    catch { return null }
  })
  const [localBusy, setLocalBusy] = useState(false)
  const [localError, setLocalError] = useState('')

  useEffect(() => {
    if (localWorkspaceId) {
      setLoading(false)
      return
    }
    if (!supabase) { setLoading(false); return }
    let active = true
    supabase.auth.getSession().then(({ data, error }) => {
      if (!active) return
      if (error) console.error('Session restore failed:', error.message)
      setSession(data.session)
      setLoading(false)
    })
    const { data: { subscription } } = supabase.auth.onAuthStateChange((_event, next) => {
      if (!active) return
      setSession(next)
      setLoading(false)
    })
    return () => { active = false; subscription.unsubscribe() }
  }, [localWorkspaceId])

  async function enterNewLocalWorkspace() {
    if (localBusy) return
    setLocalBusy(true)
    setLocalError('')
    try {
      const workspace = await createLocalWorkspace()
      localStorage.setItem(ACTIVE_LOCAL_WORKSPACE_KEY, workspace.id)
      setLocalWorkspaceId(workspace.id)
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
      localStorage.setItem(ACTIVE_LOCAL_WORKSPACE_KEY, workspace.id)
      setLocalWorkspaceId(workspace.id)
    } catch (error) {
      setLocalError(error instanceof Error ? error.message : '本机导入失败。')
    } finally {
      setLocalBusy(false)
    }
  }

  function exitLocalWorkspace() {
    try { localStorage.removeItem(ACTIVE_LOCAL_WORKSPACE_KEY) } catch { /* The session can still return to the landing page. */ }
    setLocalWorkspaceId(null)
    setLoading(true)
  }

  return <div className="app">
    {localWorkspaceId
      ? <LocalWorkspace workspaceId={localWorkspaceId} onExit={exitLocalWorkspace}/>
      : loading ? <div className="loading"><span>知</span><p>正在准备你的空间…</p></div> :
        session && supabase ? <KnowledgeWorkspace client={supabase} session={session}/> :
        <main className="landing">
          <header className="topbar"><a className="brand" href="#home"><span className="brand-mark">知</span><span><b>知行</b><small>PERSONAL WORKSPACE</small></span></a><span className="private"><i/>PRIVATE BY DESIGN</span></header>
          <section className="hero">
            <div className="hero-copy"><p className="eyebrow">A SPACE TO THINK & DO</p><h1>让知识有序，<br/><em>让行动发生。</em></h1><p className="muted description">你的个人知识与信息管理空间。记录灵感、整理经验，让每一次思考都能成为下一步行动的起点。</p><div className="points"><span><CheckCircle2 size={16}/>PC 与手机浏览器访问</span><span><CheckCircle2 size={16}/>本机独立保存，云端可选同步</span></div></div>
            <div className="hero-aside">
              {isSupabaseConfigured && supabase
                ? <Login client={supabase}/>
                : <section className="notice"><div className="auth-icon"><Cloud size={20}/></div><h2>云端服务尚未连接</h2><p>本机空间不需要配置云端服务，也可以独立创建和使用。</p><p className="notice-foot">连接 Supabase 后，仍可使用原有云端账号空间。</p></section>}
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
              </section>
            </div>
          </section>
          <footer>知行 · PERSONAL KNOWLEDGE SPACE <span>持续沉淀，知行合一。</span></footer>
        </main>}
  </div>
}
