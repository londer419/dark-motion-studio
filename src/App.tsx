import { useEffect, useRef, useState } from 'react'
import { Aperture, ArrowDown, Check, Clapperboard, Download, Film, ImagePlus, LoaderCircle, Music2, Play, Plus, Settings2, Sparkles, WandSparkles, X } from 'lucide-react'
import { FFmpeg } from '@ffmpeg/ffmpeg'
import { fetchFile, toBlobURL } from '@ffmpeg/util'

type Scene = { id: string; file: File; url: string; name: string }

const fmt = (n: number) => {
  const s = Math.max(0, Math.floor(n))
  return `${String(Math.floor(s / 60)).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`
}

export default function App() {
  const [scenes, setScenes] = useState<Scene[]>([])
  const [duration, setDuration] = useState(4)
  const [motion, setMotion] = useState(55)
  const [look, setLook] = useState('noir')
  const [format, setFormat] = useState('9:16')
  const [status, setStatus] = useState('Adicione imagens para começar')
  const [busy, setBusy] = useState(false)
  const [progress, setProgress] = useState(0)
  const [previewing, setPreviewing] = useState(false)
  const [music, setMusic] = useState<File | null>(null)
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const rafRef = useRef<number | null>(null)
  const imagesRef = useRef<HTMLImageElement[]>([])
  const ffmpegRef = useRef<FFmpeg | null>(null)
  const fileInput = useRef<HTMLInputElement>(null)
  const musicInput = useRef<HTMLInputElement>(null)

  const ratio = format === '9:16' ? [720, 1280] : format === '1:1' ? [1080, 1080] : [1280, 720]
  const total = scenes.length * duration

  useEffect(() => {
    let active = true
    const loaded = scenes.map(scene => {
      const img = new Image()
      img.src = scene.url
      return new Promise<HTMLImageElement>(resolve => {
        img.onload = () => resolve(img)
        img.onerror = () => resolve(img)
      })
    })
    Promise.all(loaded).then(imgs => { if (active) imagesRef.current = imgs })
    return () => { active = false }
  }, [scenes])

  useEffect(() => {
    if (canvasRef.current) {
      canvasRef.current.width = ratio[0]
      canvasRef.current.height = ratio[1]
      const ctx = canvasRef.current.getContext('2d')
      if (ctx && scenes.length) drawFrame(ctx, 0, true)
    }
  }, [format, scenes, duration, motion, look])

  useEffect(() => () => {
    if (rafRef.current) cancelAnimationFrame(rafRef.current)
    scenes.forEach(s => URL.revokeObjectURL(s.url))
  }, [])

  const addFiles = (files: FileList | File[]) => {
    const accepted = Array.from(files).filter(f => f.type.startsWith('image/'))
    const next = accepted.map(file => ({ id: crypto.randomUUID(), file, url: URL.createObjectURL(file), name: file.name }))
    setScenes(prev => [...prev, ...next])
    if (accepted.length) setStatus(`${accepted.length} imagem(ns) adicionada(s)`)
  }

  const removeScene = (id: string) => setScenes(prev => {
    const item = prev.find(s => s.id === id)
    if (item) URL.revokeObjectURL(item.url)
    return prev.filter(s => s.id !== id)
  })

  const drawFrame = (ctx: CanvasRenderingContext2D, time: number, preview = false) => {
    const [w, h] = ratio
    const index = Math.min(scenes.length - 1, Math.floor(time / duration))
    const local = (time - index * duration) / duration
    const img = imagesRef.current[index]
    ctx.fillStyle = '#070a0b'
    ctx.fillRect(0, 0, w, h)
    if (!img?.naturalWidth) return
    const scaleBase = Math.max(w / img.naturalWidth, h / img.naturalHeight)
    const zoom = 1.02 + (motion / 100) * (0.11 + local * 0.035)
    const dw = img.naturalWidth * scaleBase * zoom
    const dh = img.naturalHeight * scaleBase * zoom
    const drift = (motion / 100) * 0.035
    const direction = index % 2 === 0 ? 1 : -1
    const x = (w - dw) / 2 + (local - 0.5) * w * drift * direction
    const y = (h - dh) / 2 + (local - 0.5) * h * drift * -direction
    ctx.save()
    ctx.filter = look === 'noir'
      ? 'brightness(0.72) contrast(1.28) saturate(0.72) sepia(0.13) hue-rotate(145deg)'
      : look === 'gold'
        ? 'brightness(0.82) contrast(1.2) saturate(0.9) sepia(0.3)'
        : 'brightness(0.78) contrast(1.25) saturate(0.75) hue-rotate(165deg)'
    ctx.drawImage(img, x, y, dw, dh)
    ctx.restore()
    const vignette = ctx.createRadialGradient(w / 2, h / 2, h * 0.12, w / 2, h / 2, h * 0.72)
    vignette.addColorStop(0, 'rgba(0,0,0,0)')
    vignette.addColorStop(1, 'rgba(0,0,0,0.72)')
    ctx.fillStyle = vignette
    ctx.fillRect(0, 0, w, h)
    const fade = Math.min(1, local * 8, (1 - local) * 8)
    if (!preview && index > 0 && local < 0.12) {
      ctx.fillStyle = `rgba(0,0,0,${(1 - local / 0.12) * 0.55})`
      ctx.fillRect(0, 0, w, h)
    }
    ctx.globalAlpha = 1
    void fade
  }

  const stopPreview = () => {
    if (rafRef.current) cancelAnimationFrame(rafRef.current)
    rafRef.current = null
    setPreviewing(false)
  }

  const startPreview = () => {
    if (!scenes.length || !canvasRef.current) return
    stopPreview()
    setPreviewing(true)
    const start = performance.now()
    const ctx = canvasRef.current.getContext('2d')
    if (!ctx) return
    const tick = (now: number) => {
      const t = ((now - start) / 1000) % Math.max(1, total)
      drawFrame(ctx, t, true)
      rafRef.current = requestAnimationFrame(tick)
    }
    rafRef.current = requestAnimationFrame(tick)
  }

  const renderVideo = async () => {
    if (!scenes.length || !canvasRef.current || busy) return
    stopPreview()
    setBusy(true)
    setProgress(0)
    setStatus('Preparando renderização…')
    const canvas = canvasRef.current
    const ctx = canvas.getContext('2d')
    if (!ctx) { setBusy(false); return }
    const stream = canvas.captureStream(30)
    const chunks: BlobPart[] = []
    const mime = MediaRecorder.isTypeSupported('video/webm;codecs=vp9') ? 'video/webm;codecs=vp9' : 'video/webm'
    const recorder = new MediaRecorder(stream, { mimeType: mime, videoBitsPerSecond: 8_000_000 })
    recorder.ondataavailable = e => { if (e.data.size) chunks.push(e.data) }
    const done = new Promise<Blob>(resolve => {
      recorder.onstop = () => resolve(new Blob(chunks, { type: 'video/webm' }))
    })
    recorder.start()
    const fps = 30
    const frames = Math.ceil(total * fps)
    const frameDelay = 1000 / fps
    const start = performance.now()
    for (let frame = 0; frame < frames; frame++) {
      drawFrame(ctx, frame / fps)
      setProgress(Math.round(((frame + 1) / frames) * 88))
      setStatus(`Renderizando quadro ${frame + 1} de ${frames}`)
      const target = start + (frame + 1) * frameDelay
      await new Promise(resolve => setTimeout(resolve, Math.max(0, target - performance.now())))
    }
    recorder.stop()
    const webm = await done
    stream.getTracks().forEach(track => track.stop())
    setProgress(90)
    setStatus('Preparando arquivo MP4…')
    try {
      const ffmpeg = ffmpegRef.current ?? new FFmpeg()
      ffmpegRef.current = ffmpeg
      if (!ffmpeg.loaded) {
        ffmpeg.on('progress', ({ progress: p }) => setProgress(90 + Math.round(p * 9)))
        const base = 'https://unpkg.com/@ffmpeg/core@0.12.10/dist/umd'
        await ffmpeg.load({
          coreURL: await toBlobURL(`${base}/ffmpeg-core.js`, 'text/javascript'),
          wasmURL: await toBlobURL(`${base}/ffmpeg-core.wasm`, 'application/wasm'),
        })
      }
      await ffmpeg.writeFile('input.webm', await fetchFile(webm))
      await ffmpeg.exec(['-i', 'input.webm', '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-movflags', '+faststart', 'output.mp4'])
      const data = await ffmpeg.readFile('output.mp4')
      const mp4Bytes = new Uint8Array(data.length)
      mp4Bytes.set(data)
      const mp4 = new Blob([mp4Bytes.buffer], { type: 'video/mp4' })
      downloadBlob(mp4, 'dark-motion-studio.mp4')
      setStatus('Vídeo MP4 pronto!')
    } catch (error) {
      console.error(error)
      downloadBlob(webm, 'dark-motion-studio.webm')
      setStatus('MP4 indisponível neste navegador. Baixei a versão WebM.')
    }
    setProgress(100)
    setBusy(false)
  }

  const downloadBlob = (blob: Blob, name: string) => {
    const url = URL.createObjectURL(blob)
    const a = document.createElement('a')
    a.href = url
    a.download = name
    a.click()
    URL.revokeObjectURL(url)
  }

  const handleDrop = (e: React.DragEvent) => {
    e.preventDefault()
    addFiles(e.dataTransfer.files)
  }

  return (
    <main className="app-shell">
      <header className="topbar">
        <a className="brand" href="#top"><span className="brand-mark"><Aperture size={20}/></span><span>DARK<span className="brand-light"> MOTION</span><small>STUDIO / AUTO EDITOR</small></span></a>
        <div className="top-status"><span className="live-dot"/> MOTOR DE EDIÇÃO <b>● ONLINE</b></div>
        <a className="github-link" href="https://github.com/londer419/dark-motion-studio" target="_blank" rel="noreferrer">GITHUB <ArrowDown size={13}/></a>
      </header>

      <section className="hero" id="top">
        <div className="eyebrow"><Sparkles size={13}/> CINEMATIC STORYTELLING ENGINE</div>
        <h1>TRANSFORME IMAGENS<br/><em>EM HISTÓRIAS.</em></h1>
        <p>Seu editor automático de vídeos com movimento cinematográfico, atmosfera sombria e estética de narrativa visual.</p>
      </section>

      <div className="workspace">
        <section className="panel assets-panel">
          <div className="panel-heading"><div><span className="step">01 / MATERIAL</span><h2>Suas imagens</h2></div><span className="count">{scenes.length.toString().padStart(2, '0')} ARQUIVOS</span></div>
          <div className="dropzone" onDragOver={e => e.preventDefault()} onDrop={handleDrop} onClick={() => fileInput.current?.click()}>
            <input ref={fileInput} type="file" accept="image/*" multiple hidden onChange={e => e.target.files && addFiles(e.target.files)}/>
            <div className="upload-icon"><ImagePlus size={24}/></div>
            <strong>Arraste suas imagens aqui</strong>
            <span>ou clique para selecionar arquivos</span>
            <small>JPG · PNG · WEBP · MÚLTIPLOS ARQUIVOS</small>
          </div>
          {scenes.length > 0 && <div className="scene-list">
            {scenes.map((scene, i) => <div className="scene-item" key={scene.id}><img src={scene.url} alt=""/><span className="scene-number">{String(i + 1).padStart(2, '0')}</span><span className="scene-name">{scene.name}</span><button className="icon-button" onClick={() => removeScene(scene.id)} aria-label="Remover imagem"><X size={15}/></button></div>)}
          </div>}
          <button className="subtle-button" onClick={() => fileInput.current?.click()}><Plus size={15}/> ADICIONAR MAIS IMAGENS</button>
        </section>

        <section className="panel preview-panel">
          <div className="panel-heading"><div><span className="step">02 / MONITOR</span><h2>Pré-visualização</h2></div><span className="preview-tag"><span className="live-dot"/> LIVE PREVIEW</span></div>
          <div className={`preview-stage ${format === '9:16' ? 'portrait' : format === '1:1' ? 'square' : 'landscape'}`}>
            <canvas ref={canvasRef} width={ratio[0]} height={ratio[1]}/>
            {scenes.length === 0 && <div className="empty-preview"><Film size={30}/><span>SUA PRÓXIMA HISTÓRIA<br/>COMEÇA AQUI</span></div>}
            {scenes.length > 0 && !previewing && !busy && <button className="play-overlay" onClick={startPreview}><Play size={22} fill="currentColor"/></button>}
            {previewing && <button className="preview-stop" onClick={stopPreview}>PARAR PRÉVIA</button>}
            {busy && <div className="render-overlay"><LoaderCircle className="spin" size={28}/><b>{progress}%</b><span>RENDERIZANDO SEU FILME</span></div>}
          </div>
          <div className="preview-footer"><span><span className="live-dot"/> {status}</span><span>{fmt(total)} TOTAL</span></div>
        </section>

        <section className="panel settings-panel">
          <div className="panel-heading"><div><span className="step">03 / DIREÇÃO</span><h2>Estilo do filme</h2></div><Settings2 size={18} className="muted-icon"/></div>
          <div className="setting-block">
            <label>ATMOSFERA VISUAL</label>
            <div className="look-options">
              <button className={look === 'noir' ? 'look-option selected' : 'look-option'} onClick={() => setLook('noir')}><span className="look-swatch noir"/>NOIR VERDE</button>
              <button className={look === 'blue' ? 'look-option selected' : 'look-option'} onClick={() => setLook('blue')}><span className="look-swatch blue"/>AZUL NOTURNO</button>
              <button className={look === 'gold' ? 'look-option selected' : 'look-option'} onClick={() => setLook('gold')}><span className="look-swatch gold"/>DOURADO</button>
            </div>
          </div>
          <div className="setting-block">
            <div className="range-label"><label>DURAÇÃO POR IMAGEM</label><b>{duration}s</b></div>
            <input type="range" min="2" max="8" value={duration} onChange={e => setDuration(Number(e.target.value))}/>
            <div className="range-ends"><span>2 SEG</span><span>8 SEG</span></div>
          </div>
          <div className="setting-block">
            <div className="range-label"><label>INTENSIDADE DO MOVIMENTO</label><b>{motion}%</b></div>
            <input type="range" min="0" max="100" value={motion} onChange={e => setMotion(Number(e.target.value))}/>
            <div className="range-ends"><span>SUTIL</span><span>DINÂMICO</span></div>
          </div>
          <div className="setting-block">
            <label>FORMATO DE SAÍDA</label>
            <div className="format-options">
              {['9:16', '1:1', '16:9'].map(f => <button key={f} className={format === f ? 'format-option selected' : 'format-option'} onClick={() => setFormat(f)}>{f}</button>)}
            </div>
          </div>
          <div className="setting-block">
            <label>TRILHA SONORA <span className="optional">OPCIONAL</span></label>
            <input ref={musicInput} type="file" accept="audio/*" hidden onChange={e => setMusic(e.target.files?.[0] ?? null)}/>
            <button className="music-button" onClick={() => musicInput.current?.click()}><Music2 size={16}/><span>{music?.name ?? 'Adicionar áudio (em breve)'}</span>{music && <Check size={15}/>}</button>
            <small className="helper">O áudio será habilitado na próxima etapa do editor.</small>
          </div>
          <div className="duration-total"><span>DURAÇÃO ESTIMADA</span><b>{fmt(total)}</b></div>
        </section>
      </div>

      <section className="export-bar">
        <div className="export-copy"><div className="export-icon"><WandSparkles size={20}/></div><div><b>PRONTO PARA CRIAR?</b><span>O motor aplica movimento, cor e ritmo automaticamente.</span></div></div>
        <div className="export-action">{busy && <div className="progress-track"><div style={{width: `${progress}%`}}/></div>}<button className="render-button" disabled={!scenes.length || busy} onClick={renderVideo}>{busy ? <><LoaderCircle className="spin" size={17}/> RENDERIZANDO…</> : <><Clapperboard size={17}/> GERAR VÍDEO <Download size={16}/></>}</button></div>
      </section>
      <footer><span>DARK MOTION STUDIO <b>V1.0</b></span><span>FEITO PARA CONTAR HISTÓRIAS <span className="footer-dot">◆</span></span></footer>
    </main>
  )
}