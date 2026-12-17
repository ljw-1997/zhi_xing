import { useEffect, useState, type FormEvent } from 'react'
import type { Session, SupabaseClient } from '@supabase/supabase-js'
import {
  ArrowRight, BookOpenText, CheckCircle2, Cloud, KeyRound, LockKeyhole, Mail,
} from 'lucide-react'
import { isSupabaseConfigured, supabase } from './lib/supabase'
import { KnowledgeWorkspace } from './modules/knowledge/components/KnowledgeWorkspace'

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
  const [view, setView] = useState<'home' | 'knowledge'>('home')

  useEffect(() => {
    if (!supabase) { setLoading(false); return }
    let active = true
    supabase.auth.getSession().then(({ data, error }) => {
      if (!active) return
      if (error) console.error('Session restore failed:', error.message)
      setSession(data.session)
      setLoading(false)
    })
    const { data: { subscription } } = supabase.auth.onAuthStateChange((_event, next) => {
      setSession(next)
      if (!next) setView('home')
      setLoading(false)
    })
    return () => { active = false; subscription.unsubscribe() }
  }, [])

  return <div className="app">
    {loading ? <div className="loading"><span>知</span><p>正在准备你的空间…</p></div> :
      session && supabase && view === 'knowledge' ? <KnowledgeWorkspace client={supabase} session={session} onGoHome={() => setView('home')}/> :
      <main className="landing">
        <header className="topbar"><a className="brand" href="#home"><span className="brand-mark">知</span><span><b>知行</b><small>PERSONAL WORKSPACE</small></span></a><span className="private"><i/>PRIVATE BY DESIGN</span></header>
        <section className="hero">
          <div className="hero-copy"><p className="eyebrow">A SPACE TO THINK & DO</p><h1>让知识有序，<br/><em>让行动发生。</em></h1><p className="muted description">你的个人知识与信息管理空间。记录灵感、整理经验，让每一次思考都能成为下一步行动的起点。</p><div className="points"><span><CheckCircle2 size={16}/>PC 与手机浏览器访问</span><span><CheckCircle2 size={16}/>账号级数据权限隔离</span></div></div>
          <div className="hero-aside">{session && supabase ? <section className="auth-card home-entry-card"><div className="auth-icon"><BookOpenText size={20}/></div><p className="eyebrow">YOUR PERSONAL SPACE</p><h2>你的知识空间已准备就绪</h2><p className="muted home-account">当前登录：{session.user.email ?? '个人账号'}</p><button className="primary" type="button" onClick={() => setView('knowledge')}>进入知识空间 <ArrowRight size={17}/></button><div className="footnote"><LockKeyhole size={14}/>你的笔记保存在个人云端空间，可在 PC 与手机间同步。</div></section> : isSupabaseConfigured && supabase ? <Login client={supabase}/> : <section className="notice"><div className="auth-icon"><Cloud size={20}/></div><h2>还差一步：连接云端项目</h2><p>在本地 .env.local 或 GitHub Actions Variables 中设置：</p><pre>VITE_SUPABASE_URL=项目 URL<br/>VITE_SUPABASE_PUBLISHABLE_KEY=sb_publishable_…</pre><p className="notice-foot">只使用 Publishable Key。不要将 Secret Key 或 Service Role Key 放入前端或公开仓库。</p></section>}</div>
        </section>
        <footer>知行 · PERSONAL KNOWLEDGE SPACE <span>持续沉淀，知行合一。</span></footer>
      </main>}
  </div>
}
