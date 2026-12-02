'use strict';

const pages = [document.querySelector('#pagina-1'), document.querySelector('#pagina-2')];
const status = document.querySelector('#estado');
const progress = document.querySelector('#carga');
const previous = document.querySelector('#anterior');
const next = document.querySelector('#siguiente');
const sentenceSegmenter = new Intl.Segmenter('es', {granularity: 'sentence'});
const positions = [[16.14], [33.49, 54.98], [9.43], [30.46], [55.33, 69.49], [81.12]];
const icons = {
  play: 'M3 9v6h4l5 4V5L7 9H3zm11 .25v5.5a3 3 0 0 0 0-5.5zm0-4v2a5 5 0 0 1 0 9.5v2a7 7 0 0 0 0-13.5z',
  pause: 'M6 4h4v16H6zm8 0h4v16h-4z',
  stop: 'M5 5h14v14H5z'
};

let visiblePage = 0;
let playback;
let modelPromise;

function report(message) {
  status.textContent = message;
  status.parentElement.hidden = !message;
}

function spokenText(text) {
  return text.replace(/\bEEUU\b/g, 'Estados Unidos')
    .replace(/\bsiglo XVIII\b/g, 'siglo dieciocho')
    .replace(/\bLuis XVI\b/g, 'Luis dieciséis')
    .replace(/\bVíctor Manuel II\b/g, 'Víctor Manuel segundo')
    .replace(/\bGuillermo I\b/g, 'Guillermo primero')
    .replace(/\bII Reich\b/g, 'segundo raij')
    .replace(/\bsans-culottes\b/gi, 'san culót')
    .replace(/\bRobespierre\b/g, 'Robespiér')
    .replace(/\bCavour\b/g, 'Cavúr')
    .replace(/\bZollverein\b/g, 'Tsolferráin');
}

function speechWeight(text) {
  return spokenText(text).replace(/\d+/g, number => 'x'.repeat(number.length * 3))
    .replace(/[,:;–]/g, 'xxx')
    .replace(/\s/g, '').length;
}

function addControls(page, title, top, blocks) {
  const group = document.createElement('div');
  group.className = 'mandos-apartado';
  group.style.setProperty('--posicion', top + '%');
  group.setAttribute('role', 'group');
  group.setAttribute('aria-label', title);
  const control = {};
  for (const [action, label] of [['play', 'Escuchar'], ['pause', 'Pausa'], ['stop', 'Parar']]) {
    const button = document.createElement('button');
    button.type = 'button';
    button.title = label + ' · ' + title;
    button.setAttribute('aria-label', label + ' · ' + title);
    button.innerHTML = '<svg aria-hidden="true" viewBox="0 0 24 24"><path d="' + icons[action] + '"/></svg>';
    button.disabled = action !== 'play';
    control[action] = button;
    group.append(button);
  }
  page.querySelector('.mandos').append(group);
  control.play.addEventListener('click', () => void startOrResume(control, blocks));
  control.pause.addEventListener('click', () => void pauseReading(control));
  control.stop.addEventListener('click', () => stopReading());
}

const phaseCues = {
  '1.': 'Fase uno, ',
  '2.': 'Fase dos, ',
  '3.': 'Fase tres, ',
  '4.': 'Fase cuatro, '
};

const listCues = [
  [],
  [
    ['Económicas: ', 'Primera causa, la económica: ', 'Primera causa, la '],
    ['Sociales: ', 'Segunda causa, la social: ', 'Segunda causa, la '],
    ['Político-ideológicas: ', 'Tercera causa, la político-ideológica: ', 'Tercera causa, la '],
    ['Girondinos: ', 'Primera etapa, los girondinos: ', 'Primera etapa, los '],
    ['Jacobinos: ', 'Segunda etapa, los jacobinos: ', 'Segunda etapa, los '],
    ['Termidorianos: ', 'Tercera etapa, los termidorianos: ', 'Tercera etapa, los ']
  ],
  [
    ['Final.', 'Por último, el regreso y la derrota de Napoleón.']
  ],
  [
    ['Liberalismo: ', 'La primera es el liberalismo: ', 'La primera es el '],
    ['Nacionalismo: ', 'La segunda es el nacionalismo: ', 'La segunda es el ']
  ],
  [
    ['Cavour ', 'Primero, Cavour ', 'Primero, '],
    ['Garibaldi ', 'Después, Garibaldi ', 'Después, '],
    ['En 1861 ', 'Por último, en 1861 ', 'Por último, en '],
    ['Prusia creó ', 'En lo económico, Prusia creó ', 'En lo económico, '],
    ['Bismarck, ', 'En lo militar, Bismarck, ', 'En lo militar, '],
    ['En 1871 ', 'Como resultado, en 1871 ', 'Como resultado, en ']
  ],
  []
];

function narrationCue(sectionIndex, type, text) {
  const cue = listCues[sectionIndex].find(([opening]) => text.startsWith(opening));
  if (cue) {
    const [opening, prefix, lead = ''] = cue;
    return {prefix, skip: opening.length, lead};
  }
  if (sectionIndex === 1) {
    if (type === 'h3' && text === 'Fases') {
      const lead = 'Ahora vamos a ver las ';
      return {prefix: lead + 'fases de la Revolución Francesa.', skip: text.length, lead};
    }
    if (phaseCues[type]) return {prefix: phaseCues[type]};
  }
  if (sectionIndex === 2) {
    if (text.startsWith('Consulado ')) return {prefix: 'Primera etapa, el '};
    if (text.startsWith('Imperio ')) return {prefix: 'Segunda etapa, el '};
  }
  if (sectionIndex === 4 && text === 'Estaba dividida en seis Estados.') {
    return {suffix: ' Para seguir su unificación, fíjate en tres momentos.'};
  }
  return {};
}

function setupSections() {
  for (const [index, section] of sections.entries()) {
    const page = pages[index < 2 ? 0 : 1];
    const layer = page.querySelector('.subrayados');
    const words = [...section.keys].sort((a, b) => b.length - a.length)
      .map(word => word.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'));
    const pattern = new RegExp(
      '(?<![\\p{L}\\p{N}])(?:' + words.join('|') + ')(?![\\p{L}\\p{N}])', 'giu'
    );
    let markIndex = 0;
    const groups = [];
    let group = {title: section.title, blocks: []};
    for (const [type, text] of [['h2', section.title], ...section.literal]) {
      const terms = Array.from(text.matchAll(pattern), match => ({
        offset: match.index,
        lines: marks[index][markIndex++].map(({x,y,w,h}) => {
          const line = document.createElement('span');
          line.className = 'subrayado';
          line.style.left = 100 * x + '%';
          line.style.top = 100 * (y - h) + '%';
          line.style.height = 100 * h + '%';
          line.style.width = 100 * w + '%';
          layer.append(line);
          return line;
        })
      }));
      if (type === 'h3') {
        if (groups.length === 0) group.title = text;
        else group = {title: text, blocks: []};
        groups.push(group);
      }
      group.blocks.push({text, terms, cue: narrationCue(index, type, text)});
    }
    if (!groups.length) groups.push(group);
    groups.forEach(({title, blocks}, i) => addControls(page, title, positions[index][i], blocks));
  }
}

function loadVoice() {
  if (modelPromise) return modelPromise;
  progress.hidden = false;
  progress.removeAttribute('value');
  const modelBase = 'https://orientadoracarmenmora-max.github.io/eso-preevaluacion/phonon/modelo-phonon-es-v1/';
  const voice = new URL('./phonon/voces/FaLVVqpFQcDOtq45.safetensors', document.baseURI);
  modelPromise = import('./phonon/motor/index.js').then(({PhononTTS}) => PhononTTS.load({
    lang: 'es', quant: 'q8', device: 'cpu', threads: 1,
    model: {
      config: modelBase + 'config.json',
      tokenizer: modelBase + 'tokenizer.json',
      weights: {q8: modelBase + 'model.q8.gguf'},
      voices: {Guillermo: voice.href},
      defaultVoice: 'Guillermo'
    },
    onProgress({file, loaded, total}) {
      if (file === 'weights' && total) progress.value = 100 * loaded / total;
    }
  })).catch(error => {
    modelPromise = undefined;
    throw error;
  }).finally(() => { progress.hidden = true; });
  return modelPromise;
}

function stopReading() {
  if (playback) {
    const {controller, audio, frame, controls} = playback;
    playback = undefined;
    controller.abort();
    cancelAnimationFrame(frame);
    controls.pause.disabled = true;
    controls.stop.disabled = true;
    void audio.close().catch(() => {});
  }
  report('');
}

async function pauseReading(controls) {
  const run = playback;
  if (run?.controls !== controls || run.paused) return;
  run.paused = true;
  controls.pause.disabled = true;
  try {
    await run.audio.suspend();
  } catch (error) {
    if (playback === run) {
      stopReading();
      report('No se pudo pausar la lectura.');
    }
  }
}

async function startOrResume(controls, blocks) {
  const current = playback;
  if (current?.controls === controls) {
    if (!current.paused) return;
    current.paused = false;
    controls.pause.disabled = false;
    try {
      await current.audio.resume();
    } catch (error) {
      if (playback === current) {
        stopReading();
        report('No se pudo reanudar la lectura.');
      }
    }
    return;
  }

  stopReading();
  if (location.protocol === 'file:') {
    report('Abre «Abrir Historia en Mac.command» o la página de GitHub para escuchar a Guillermo.');
    return;
  }
  const Context = window.AudioContext || window.webkitAudioContext;
  if (!Context) {
    report('Este navegador no puede reproducir la voz de Guillermo.');
    return;
  }
  const audio = new Context();
  const controller = new AbortController();
  const run = {audio, controller, controls, paused: false};
  playback = run;
  const {signal} = controller;
  controls.pause.disabled = false;
  controls.stop.disabled = false;
  for (const {terms} of blocks) {
    for (const {lines} of terms) {
      for (const line of lines) line.classList.remove('visible');
    }
  }
  report('Preparando la voz de Guillermo…');
  let end = 0;
  let last;
  let started = false;
  const pendingMarks = [];

  function showMarks() {
    while (pendingMarks.length && pendingMarks[0].time <= audio.currentTime) {
      const {lines} = pendingMarks.shift();
      for (const line of lines) line.classList.add('visible');
    }
    run.frame = requestAnimationFrame(showMarks);
  }

  try {
    const [model] = await Promise.all([loadVoice(), audio.resume()]);
    if (signal.aborted) return;
    run.frame = requestAnimationFrame(showMarks);
    for (const {text, terms, cue} of blocks) {
      for (const {segment, index} of sentenceSegmenter.segment(text)) {
        const sentence = segment.trimEnd();
        const {prefix = '', suffix = '', skip = 0, lead = ''} = index === 0 ? cue : {};
        const narrated = prefix + sentence.slice(skip) + suffix;
        const pcm = await model.synth(spokenText(narrated), {voice: 'Guillermo', signal});
        if (signal.aborted) return;
        if (!pcm.length) continue;
        const buffer = audio.createBuffer(1, pcm.length, model.sampleRate);
        buffer.copyToChannel(pcm, 0);
        const source = audio.createBufferSource();
        source.buffer = buffer;
        source.connect(audio.destination);
        const start = Math.max(end, audio.currentTime + 0.045);
        const total = speechWeight(narrated);
        for (const {offset, lines} of terms) {
          if (offset < index || offset >= index + sentence.length) continue;
          const position = offset - index;
          const preceding = position < skip ? lead : prefix + sentence.slice(skip, position);
          const fraction = speechWeight(preceding) / total;
          pendingMarks.push({lines, time: start + fraction * buffer.duration});
        }
        last = new Promise(resolve => {
          const done = () => {
            signal.removeEventListener('abort', done);
            resolve();
          };
          source.onended = done;
          signal.addEventListener('abort', done, {once: true});
        });
        source.start(start);
        end = start + buffer.duration;
        if (!started) {
          report('');
          started = true;
        }
      }
      end += 0.16;
    }
    if (!last) throw new Error('Phonon no generó audio');
    await last;
    if (playback === run) stopReading();
  } catch (error) {
    if (playback === run) {
      console.warn('Phonon:', error);
      stopReading();
      report('No se pudo reproducir la voz de Guillermo. Comprueba la conexión y vuelve a pulsar el altavoz.');
    }
  }
}

function showPage(index) {
  stopReading();
  pages[visiblePage].hidden = true;
  visiblePage = index;
  const page = pages[index];
  page.hidden = false;
  previous.hidden = index === 0;
  next.hidden = index === pages.length - 1;
  page.tabIndex = -1;
  page.focus({preventScroll: true});
  window.scrollTo(0, 0);
}

previous.addEventListener('click', () => showPage(visiblePage - 1));
next.addEventListener('click', () => showPage(visiblePage + 1));
setupSections();
