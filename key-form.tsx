'use client';
import { useEffect, useState, type FormEvent } from 'react';

export default function KeyForm() {
  const [configured, setConfigured] = useState<boolean | null>(null);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('Verificando configuração…');
  useEffect(() => {
    let mounted = true;
    fetch('/api/nvidia-key', { cache: 'no-store', credentials: 'same-origin', redirect: 'error' })
      .then(async r => { const data = await r.json(); if (mounted) { setConfigured(data.configured ?? null); setMessage(data.error || (data.configured ? 'Uma chave já está cadastrada. Você pode substituí-la abaixo.' : 'Cadastre sua chave NVIDIA para começar.')); } })
      .catch(() => { if (mounted) setMessage('Não foi possível verificar a configuração. Atualize a página.'); });
    return () => { mounted = false; };
  }, []);
  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const field = form.elements.namedItem('nvidia-api-key') as HTMLInputElement;
    const apiKey = field.value.trim();
    if (!apiKey) return;
    setBusy(true); setMessage('Salvando com segurança…');
    // Keep the credential out of React state, URLs, browser storage and logs.
    field.value = '';
    try {
      const response = await fetch('/api/nvidia-key', { method: 'POST', credentials: 'same-origin', redirect: 'error', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ apiKey }) });
      const result = await response.json();
      if (!response.ok) { setMessage(result.error || 'Não foi possível salvar. Tente novamente.'); return; }
      setConfigured(true); setMessage(result.message);
    } catch { setMessage('Não foi possível confirmar o salvamento. Atualize a página para conferir o estado antes de tentar novamente.'); }
    finally { setBusy(false); }
  }
  return <section id="configurar-chave" style={{background:'#1a241b',padding:28,borderRadius:18,margin:'36px 0'}}>
    <h2 style={{fontSize:26,marginTop:0}}>Cadastre sua chave NVIDIA</h2>
    <p style={{fontSize:17,lineHeight:1.6}}>Cole sua chave no campo abaixo. Ela será enviada somente à hospedagem privada deste plugin, armazenada com criptografia e usada para acessar a NVIDIA. Ela não será enviada à conversa.</p>
    <form method="post" action="/api/nvidia-key" onSubmit={save} autoComplete="off">
      <label htmlFor="nvidia-api-key" style={{display:'block',fontSize:17,fontWeight:600,marginBottom:10}}>Chave da API NVIDIA</label>
      <input id="nvidia-api-key" name="nvidia-api-key" type="password" placeholder="nvapi-…" required minLength={26} maxLength={506} autoComplete="off" spellCheck={false} autoCapitalize="none" disabled={busy} style={{display:'block',width:'100%',boxSizing:'border-box',fontSize:18,padding:'15px 16px',background:'#0e150f',color:'#fff',border:'1px solid #70846a',borderRadius:9}} />
      <button type="submit" disabled={busy} style={{marginTop:18,padding:'14px 22px',fontSize:17,fontWeight:650,border:0,borderRadius:9,background:busy?'#738c56':'#b0e66a',color:'#12200c',cursor:busy?'wait':'pointer'}}>{busy ? 'Salvando…' : configured ? 'Substituir chave' : 'Salvar chave'}</button>
      <p role="status" aria-live="polite" style={{fontSize:16,lineHeight:1.6,marginBottom:0}}>{message}</p>
    </form>
    <p style={{fontSize:16,lineHeight:1.6}}>O cadastro não executa inferência nem consome tokens NVIDIA. Depois de salvar, a chave fica disponível imediatamente, sem republicar.</p>
    <a href="https://build.nvidia.com" target="_blank" rel="noreferrer" style={{color:'#b0e66a',fontSize:16}}>Obter uma chave no NVIDIA Build</a>
  </section>;
}
