import {Gate} from './gate.js'
import {recognize} from './browser.js'
import {Output, splitSpeech} from './output.js'
import {Model} from './models.js'
import {lines,scenario} from '../assistant.js'

const now=()=>performance.now()
const release=stream=>stream?.getTracks().forEach(track=>track.stop())
function route(type){
  try {if(navigator.audioSession) navigator.audioSession.type=type}catch{}
}

export class Session {
  output=new Output()
  listener=new Model('listen')
  gate=new Gate()
  history=[]
  phase='idle'
  micLevel=0
  active=false
  constructor(ui) {this.ui=ui}
  set(phase,text='') {
    this.phase=phase
    this.ui.show(phase,text)
  }
  meter(){
    return this.phase==='speaking' ? this.output.meter() : this.micLevel
  }
  cancelTurn(){
    this.turn?.abort()
    this.turn=null
    this.abortRecognition?.()
    this.abortRecognition=null
    this.output.stop()
    clearTimeout(this.idleTimer)
    this.pending=false
  }
  stop(){
    this.active=false
    this.cancelTurn()
    release(this.stream)
    this.stream=null
    this.source?.disconnect()
    this.node?.disconnect()
    if(this.node)this.node.port.onmessage=null
    this.gate.reset()
    this.micLevel=0
    route('auto')
    this.set('idle')
  }
  fail(error){
    this.stop()
    this.set('error',error.message||'Please try again.')
  }
  async prepare(options, microphone) {
    this.stop()
    this.options=options
    this.turn=new AbortController()
    const signal=this.turn.signal
    this.active=microphone
    this.set('opening',microphone?'Allow microphone access':'Preparing audio')
    try {
      if(microphone)route('play-and-record')
      if (microphone || options.audible) {
        const audio=this.output.unlock()
        const context=this.output.context
        const init=[]
        if(microphone) {
          if(!navigator.mediaDevices?.getUserMedia || !context.audioWorklet) {
            audio.catch(()=>{})
            throw Error('Open the secure link directly in Safari or Chrome, or type instead.')
          }
          init.push(navigator.mediaDevices.getUserMedia({audio:{channelCount:1,echoCancellation:true,noiseSuppression:true,autoGainControl:true}})
            .then(stream=>{
              if(signal.aborted)return release(stream)
              this.stream=stream
              stream.getAudioTracks()[0].onended=()=>{
                if(this.stream===stream)this.fail(Error('Microphone disconnected. Tap to reconnect.'))
              }
            }).catch(()=>{throw Error('Allow microphone access in site settings, then tap the mic again.')})
          )
          if(!this.workletReady) init.push(context.audioWorklet.addModule('/voice/capture.js').then(()=>{this.workletReady=true}))
        }
        let timer
        try {
          await Promise.all([...init,Promise.race([audio,new Promise((_,reject)=>{
            timer=setTimeout(()=>reject(Error('Audio is paused. Tap the mic to try again.')),6000)
          })])])
        } finally {clearTimeout(timer)}
        if(signal.aborted)return false
        const warm=[]
        const loading=name=>percent=>{
          if(!signal.aborted)this.set('loading',name+(percent?' · '+percent+'%':''))
        }
        if(microphone && options.method==='local' && !this.listener.ready) {
          const progress=loading('Preparing Whisper')
          progress()
          warm.push(this.listener.run(null,progress))
        }
        if(options.audible && options.voice==='am_michael' && !this.ai) {
          for(const id of Object.keys(lines)) this.output.clip(id).catch(()=>{})
        } else if(options.audible && options.voice!=='system' && !this.output.model.ready){
          const progress=loading('Preparing voice')
          progress()
          warm.push(this.output.model.run(null,progress))
        }
        await Promise.all(warm)
        if(signal.aborted)return false
        if(microphone) {
          this.source=context.createMediaStreamSource(this.stream)
          this.node=new AudioWorkletNode(context,'capture')
          this.node.port.onmessage=({data})=>this.frame(data)
          this.node.onprocessorerror=()=>{if(this.active)this.fail(Error('Audio capture stopped. Tap to reconnect.'))}
          this.source.connect(this.node).connect(context.destination)
          this.listen()
        }
      }
      return true
    } catch(error) {
      if(!signal.aborted)this.fail(error)
      return false
    }
  }

  listen(keepFrames=false) {
    if(!this.active)return
    if(!keepFrames)this.gate.reset()
    this.set('listening')
    this.idleTimer=setTimeout(()=>this.stop(),45000)
    if(this.options.method==='browser'){
      this.abortRecognition=recognize({
        onText:text=>this.set('listening',text),
        onDone:text=>{
          this.abortRecognition=null
          clearTimeout(this.idleTimer)
          if(!text)return this.fail(Error('No speech detected. Tap the microphone to try again.'))
          this.answer(text,{end:now(),source:'Browser result'})
        },
        onError:e=>this.fail(e)
      })
    }
  }

  frame({frame,level}){
    if(!this.active)return
    this.micLevel=Math.min(1,level*10)
    const speaking=this.phase==='speaking'
    if (this.phase!=='listening' && !(speaking && this.options.interrupt))return
    if (this.options.method==='browser' && !speaking)return
    const event=this.gate.push(frame,level,{playing:speaking,pause:this.options.pause})
    if(event==='start'){
      if(speaking){
        this.cancelTurn()
        try {this.listen(true)} catch(e){return this.fail(e)}
      }
      if(this.options.method==='local'){
        clearTimeout(this.idleTimer)
        this.ui.heard()
      }
    }
    if(event==='end')this.transcribe()
  }

  async transcribe(){
    const offset=this.gate.quiet
    const end=now()-offset
    const pcm=this.gate.take()
    this.cancelTurn()
    this.turn=new AbortController()
    const signal=this.turn.signal
    this.set('thinking')
    try {
      const text=await this.listener.run(pcm)
      if(signal.aborted)return
      if(!text || /^\s*[[(].*?[\])]\s*$/.test(text))return this.listen()
      this.answer(text,{end,offset,source:'Last detected speech'})
    } catch(e){if(!signal.aborted)this.fail(e)}
  }

  async answer(text, timing={end:now(),source:'Submit'}, replay=null){
    this.cancelTurn()
    this.turn=new AbortController()
    const signal=this.turn.signal
    this.gate.reset()
    this.set('thinking')
    const previous=this.history.at(-1)?.clip
    const mode=this.ai?'local':'preview'
    if(!replay)this.history.push({role:'user',content:text,mode})
    const clip=replay?replay.clip:!this.ai?scenario(text,previous):null
    let reply=replay?.content||lines[clip]||''
    let pending='', chain=Promise.resolve(), started=false
    const onStart=()=>{
      if(started || signal.aborted)return
      started=true
      this.ui.timing(timing,now())
      this.set('speaking',reply)
    }
    const queue=part=>{
      if(!this.options.audible || signal.aborted)return
      chain=chain.then(()=>this.output.schedule({...this.options,clip,text:part,signal,onStart}))
        .catch(e=>{if(!signal.aborted)this.fail(e)})
    }
    try {
      if(this.ai && !replay){
        for await(const delta of this.ai.stream(this.history,signal)){
          if(signal.aborted)return
          reply+=delta
          this.set(started?'speaking':'thinking',reply)
          const {parts,rest}=splitSpeech(pending+delta)
          parts.forEach(queue)
          pending=rest
        }
        if(signal.aborted)return
        if(!reply.trim())throw Error('No reply generated. Try again.')
        splitSpeech(pending,true).parts.forEach(queue)
      } else if(clip)queue(reply)
      else splitSpeech(reply,true).parts.forEach(queue)
      if(!replay){
        this.history.push({role:'assistant',content:reply,mode,clip})
        this.history=this.history.slice(-50)
      }
      await chain
      await this.output.drain(signal)
      if(signal.aborted)return
      if(this.active && this.options.follow && clip!=='bye') {
        this.listen()
        this.ui.last(reply)
      } else {
        this.stop()
        this.set('reply',reply)
      }
    } catch(e){if(!signal.aborted)this.fail(e)}
  }

  action() {
    if (this.phase==='listening' && this.gate.started && this.options.method==='local')this.transcribe()
    else if (this.active && ['speaking','thinking'].includes(this.phase)) {
      this.cancelTurn()
      try {this.listen()}catch(e){this.fail(e)}
    } else this.stop()
  }
}
