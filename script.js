const imageInput = document.getElementById("imageInput");
const previewImage = document.getElementById("previewImage");
const emptyPreview = document.getElementById("emptyPreview");
const stylePrompt = document.getElementById("stylePrompt");
const generateButton = document.getElementById("generateButton");
const statusText = document.getElementById("statusText");
const musicTitle = document.getElementById("musicTitle");
const moodBadge = document.getElementById("moodBadge");
const musicDescription = document.getElementById("musicDescription");
const featureChips = document.getElementById("featureChips");
const audioPlayer = document.getElementById("audioPlayer");
const downloadLink = document.getElementById("downloadLink");
const playInlineButton = document.getElementById("playInlineButton");
const stopInlineButton = document.getElementById("stopInlineButton");

let currentImageData = null;
let currentAnalysis = null;
let currentAudioObjectUrl = null;
let audioContext = null;
let currentAudioBuffer = null;
let currentSourceNode = null;

imageInput.addEventListener("change", async (event) => {
  const [file] = event.target.files || [];
  if (!file) {
    return;
  }

  statusText.textContent = "正在讀取圖片並分析畫面特徵...";
  downloadLink.classList.remove("ready");
  downloadLink.removeAttribute("href");
  audioPlayer.removeAttribute("src");
  playInlineButton.disabled = true;
  stopInlineButton.disabled = true;
  stopInlinePlayback();

  try {
    const imageUrl = URL.createObjectURL(file);
    previewImage.src = imageUrl;
    previewImage.style.display = "block";
    emptyPreview.style.display = "none";

    currentAnalysis = await analyzeImage(file);
    currentImageData = {
      name: file.name,
      mime_type: file.type || "image/jpeg",
      image_data_url: await readFileAsDataUrl(file),
      analysis: currentAnalysis,
      prompt_style: stylePrompt.value.trim(),
    };

    renderPreAnalysis(currentAnalysis, file.name);
    generateButton.disabled = false;
    statusText.textContent = "圖片分析完成，可以開始生成音樂。";
  } catch (error) {
    console.error(error);
    generateButton.disabled = true;
    statusText.textContent = "圖片分析失敗，請換一張照片再試。";
  }
});

generateButton.addEventListener("click", async () => {
  if (!currentImageData) {
    return;
  }

  generateButton.disabled = true;
  statusText.textContent = "Python 正在根據圖片內容生成新古典純音樂...";

  try {
    currentImageData.prompt_style = stylePrompt.value.trim();
    const result = await requestMusicGeneration(currentImageData);
    renderMusicResult(result);
    statusText.textContent = result.status_text || "音樂已生成，可以直接播放或下載。";
  } catch (error) {
    console.error(error);
    statusText.textContent = `生成失敗：${error.message || "請重新嘗試"}`;
  } finally {
    generateButton.disabled = false;
  }
});

async function analyzeImage(file) {
  const image = await loadImage(file);
  const canvas = document.createElement("canvas");
  const context = canvas.getContext("2d", { willReadFrequently: true });
  const size = 160;
  canvas.width = size;
  canvas.height = size;
  context.drawImage(image, 0, 0, size, size);

  const { data } = context.getImageData(0, 0, size, size);
  const paletteCounts = new Map();
  let totalBrightness = 0;
  let totalSaturation = 0;
  let totalWarmth = 0;
  let totalContrastSeed = 0;
  let edgeHits = 0;
  let leftEnergy = 0;
  let rightEnergy = 0;
  let topEnergy = 0;
  let bottomEnergy = 0;
  const luminanceGrid = [];

  for (let y = 0; y < size; y++) {
    luminanceGrid[y] = [];
    for (let x = 0; x < size; x++) {
      const index = (y * size + x) * 4;
      const r = data[index];
      const g = data[index + 1];
      const b = data[index + 2];
      const brightness = (0.2126 * r + 0.7152 * g + 0.0722 * b) / 255;
      const max = Math.max(r, g, b);
      const min = Math.min(r, g, b);
      const saturation = max === 0 ? 0 : (max - min) / max;

      totalBrightness += brightness;
      totalSaturation += saturation;
      totalWarmth += (r - b) / 255;
      totalContrastSeed += brightness * brightness;
      luminanceGrid[y][x] = brightness;

      if (x < size / 2) {
        leftEnergy += brightness;
      } else {
        rightEnergy += brightness;
      }

      if (y < size / 2) {
        topEnergy += brightness;
      } else {
        bottomEnergy += brightness;
      }

      const bucket = `${Math.round(r / 32)}-${Math.round(g / 32)}-${Math.round(b / 32)}`;
      paletteCounts.set(bucket, (paletteCounts.get(bucket) || 0) + 1);
    }
  }

  for (let y = 0; y < size - 1; y++) {
    for (let x = 0; x < size - 1; x++) {
      const diffX = Math.abs(luminanceGrid[y][x] - luminanceGrid[y][x + 1]);
      const diffY = Math.abs(luminanceGrid[y][x] - luminanceGrid[y + 1][x]);
      if (diffX + diffY > 0.2) {
        edgeHits++;
      }
    }
  }

  const pixelCount = size * size;
  const brightness = totalBrightness / pixelCount;
  const saturation = totalSaturation / pixelCount;
  const warmth = totalWarmth / pixelCount;
  const contrast = Math.sqrt(Math.max(0, totalContrastSeed / pixelCount - brightness * brightness));
  const edgeDensity = edgeHits / ((size - 1) * (size - 1));
  const horizontalBalance = (rightEnergy - leftEnergy) / (leftEnergy + rightEnergy);
  const verticalBalance = (bottomEnergy - topEnergy) / (topEnergy + bottomEnergy);
  const palette = [...paletteCounts.entries()]
    .sort((a, b) => b[1] - a[1])
    .slice(0, 4)
    .map(([bucket]) => bucketToHex(bucket));

  return {
    brightness: round(brightness),
    saturation: round(saturation),
    warmth: round(warmth),
    contrast: round(contrast),
    edge_density: round(edgeDensity),
    horizontal_balance: round(horizontalBalance),
    vertical_balance: round(verticalBalance),
    palette,
    scene_hint: describeScene({ brightness, saturation, warmth, contrast, edgeDensity }),
  };
}

function renderPreAnalysis(analysis, fileName) {
  const mood = getMoodLabel(analysis);
  musicTitle.textContent = `${stripExtension(fileName)} 的音樂草圖`;
  moodBadge.textContent = mood;
  musicDescription.textContent = `畫面初步印象：${analysis.scene_hint}。準備把這份視覺氣質轉成約 30 秒的新古典純音樂。`;
  renderChips([
    `亮度 ${percent(analysis.brightness)}`,
    `飽和 ${percent(analysis.saturation)}`,
    `暖度 ${signedPercent(analysis.warmth)}`,
    `對比 ${percent(analysis.contrast)}`,
    `紋理 ${percent(analysis.edge_density)}`,
    `色盤 ${analysis.palette.join(" · ")}`,
  ]);
}

function renderMusicResult(result) {
  musicTitle.textContent = result.title;
  moodBadge.textContent = result.mood;
  musicDescription.textContent = result.description;

  const chips = [
    `速度 ${result.analysis.tempo_bpm} BPM`,
    `調式 ${result.analysis.scale_name}`,
    `分析 ${result.analysis_source_label}`,
    `主色 ${result.analysis.palette.join(" · ")}`,
    `亮度 ${percent(result.analysis.brightness)}`,
    `紋理 ${percent(result.analysis.edge_density)}`,
    `長度 ${result.analysis.duration_seconds} 秒`,
  ];
  renderChips(chips);

  const audioUrl = preparePlayableAudio(result);
  audioPlayer.src = audioUrl;
  audioPlayer.load();
  downloadLink.href = audioUrl;
  downloadLink.classList.add("ready");
  downloadLink.download = result.download_name || "neoclassical-photo-track.wav";
  setupInlinePlayback(result).catch((error) => {
    console.error(error);
    statusText.textContent = "音樂已生成，但網頁內播放器初始化失敗，可先下載 WAV。";
  });
}

function renderChips(items) {
  featureChips.innerHTML = "";
  items.forEach((item) => {
    const chip = document.createElement("span");
    chip.className = "feature-chip";
    chip.textContent = item;
    featureChips.appendChild(chip);
  });
}

function loadImage(file) {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const image = new Image();
    image.onload = () => {
      URL.revokeObjectURL(url);
      resolve(image);
    };
    image.onerror = reject;
    image.src = url;
  });
}

function readFileAsDataUrl(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result);
    reader.onerror = reject;
    reader.readAsDataURL(file);
  });
}

function bucketToHex(bucket) {
  const [r, g, b] = bucket.split("-").map((value) => Math.min(255, Number(value) * 32));
  return `#${[r, g, b].map((value) => value.toString(16).padStart(2, "0")).join("")}`;
}

function describeScene(metrics) {
  const descriptors = [];

  if (metrics.brightness > 0.68) {
    descriptors.push("整體偏明亮");
  } else if (metrics.brightness < 0.35) {
    descriptors.push("整體偏幽暗");
  } else {
    descriptors.push("明暗層次均衡");
  }

  if (metrics.saturation > 0.55) {
    descriptors.push("色彩鮮明");
  } else if (metrics.saturation < 0.22) {
    descriptors.push("色彩克制");
  } else {
    descriptors.push("色彩柔和");
  }

  if (metrics.edgeDensity > 0.18) {
    descriptors.push("畫面紋理豐富");
  } else {
    descriptors.push("畫面流動平滑");
  }

  if (metrics.warmth > 0.08) {
    descriptors.push("帶有溫暖氣息");
  } else if (metrics.warmth < -0.08) {
    descriptors.push("偏冷靜清透");
  }

  return descriptors.join("、");
}

function getMoodLabel(analysis) {
  if (analysis.brightness > 0.65 && analysis.saturation > 0.45) {
    return "明亮新古典";
  }
  if (analysis.brightness < 0.36 && analysis.edge_density > 0.16) {
    return "夜色敘事感";
  }
  if (analysis.warmth > 0.1) {
    return "暖霧室內樂";
  }
  if (analysis.warmth < -0.08) {
    return "冷色極簡";
  }
  return "柔和極簡";
}

function stripExtension(name) {
  return name.replace(/\.[^.]+$/, "");
}

function percent(value) {
  return `${Math.round(value * 100)}%`;
}

function signedPercent(value) {
  const sign = value > 0 ? "+" : "";
  return `${sign}${Math.round(value * 100)}%`;
}

function round(value) {
  return Number(value.toFixed(4));
}

async function requestMusicGeneration(imageData) {
  try {
    const response = await fetch("/generate", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
      },
      body: JSON.stringify(imageData),
    });

    if (!response.ok) {
      let message = `Server error: ${response.status}`;
      try {
        const body = await response.json();
        if (body?.error) {
          message = body.error;
        }
      } catch (parseError) {
        console.warn("Unable to parse error response.", parseError);
      }
      throw new Error(message);
    }

    return await response.json();
  } catch (error) {
    console.warn("Server generation failed, switching to browser fallback.", error);
    return generateMusicInBrowser(imageData);
  }
}

function generateMusicInBrowser(imageData) {
  const analysis = imageData.analysis;
  const seed = hashString(JSON.stringify({ name: imageData.name, analysis }));
  const rng = createRng(seed);
  const sampleRate = 22050;
  const durationSeconds = 30;
  const totalSamples = sampleRate * durationSeconds;
  const samples = new Float32Array(totalSamples);

  const brightness = analysis.brightness ?? 0.5;
  const saturation = analysis.saturation ?? 0.4;
  const warmth = analysis.warmth ?? 0;
  const contrast = analysis.contrast ?? 0.2;
  const edgeDensity = analysis.edge_density ?? 0.1;
  const horizontalBalance = analysis.horizontal_balance ?? 0;
  const sceneSummary = analysis.scene_hint || "畫面層次柔和";
  const palette = analysis.palette?.length ? analysis.palette : ["#d8b48f", "#8ba6a0", "#f2e7d5"];

  const scaleData = chooseScaleClient(brightness, saturation, warmth, edgeDensity, contrast);
  const tempoBpm = Math.round(58 + brightness * 22 + saturation * 12 + edgeDensity * 14);
  const rootMidi = clampNumber(52 + Math.round(((warmth + 1) / 2) * 8) + Math.round(horizontalBalance * 3), 45, 64);
  const progression = buildProgressionClient(scaleData.scale, rng, contrast, analysis.vertical_balance ?? 0);

  progression.forEach((scaleDegree, barIndex) => {
    const start = barIndex * 2.5;
    const chordRoot = midiToFreq(rootMidi + scaleDegree);
    const chordIntervals = [0, 7, 12 + (scaleData.scale.length > 5 ? 4 : 3)];
    if (brightness > 0.62) {
      chordIntervals.push(19);
    }

    chordIntervals.forEach((interval, noteIndex) => {
      addTone(samples, sampleRate, {
        start,
        duration: 3.6,
        freq: chordRoot * 2 ** (interval / 12),
      amplitude: 0.072 - noteIndex * 0.008 + saturation * 0.01,
      waveform: "sine",
      attack: 0.9,
      release: 2.4,
      tremolo: 0.02 + edgeDensity * 0.08,
      tremoloRate: 0.1 + noteIndex * 0.04,
    });
  });
  });

  const beatSeconds = 60 / tempoBpm;
  const noteCount = Math.floor(durationSeconds / Math.max(0.45, beatSeconds / 1.2));
  const stepTime = durationSeconds / noteCount;
  for (let index = 0; index < noteCount; index += 1) {
    if (rng() > Math.min(0.82, 0.32 + edgeDensity * 0.45)) {
      continue;
    }

    const degree = scaleData.scale[index % scaleData.scale.length];
    const leapOptions = [0, 2, 4, 7];
    const leap = leapOptions[Math.floor(rng() * leapOptions.length)];
    let midi = rootMidi + 12 + degree + leap;
    if (index % 6 === 0 && contrast > 0.18) {
      midi += 2;
    }

    addTone(samples, sampleRate, {
      start: index * stepTime + Math.sin(index * 0.7) * (0.04 + Math.abs(horizontalBalance) * 0.08) * beatSeconds,
      duration: 0.8 + rng() * 0.55,
      freq: midiToFreq(midi),
      amplitude: 0.048 + brightness * 0.014,
      waveform: "triangle",
      attack: 0.01,
      release: 0.5,
      vibrato: 0.0008 + saturation * 0.0015,
      vibratoRate: 4.0 + rng() * 1.1,
    });
  }

  const bassEvents = Math.floor(durationSeconds / Math.max(1.8, beatSeconds * 2.8));
  for (let index = 0; index < bassEvents; index += 1) {
    const degree = progression[index % progression.length];
    addTone(samples, sampleRate, {
      start: index * (durationSeconds / bassEvents),
      duration: 1.8,
      freq: midiToFreq(rootMidi - 12 + degree),
      amplitude: 0.05,
      waveform: "sine",
      attack: 0.02,
      release: 0.9,
    });
  }

  const sparkleEvents = Math.floor(durationSeconds * (0.4 + (0.08 + saturation * 0.18)));
  for (let index = 0; index < sparkleEvents; index += 1) {
    const scaleChoice = scaleData.scale[Math.floor(rng() * scaleData.scale.length)];
    const jumpOptions = [0, 7, 12];
    const jump = jumpOptions[Math.floor(rng() * jumpOptions.length)];
    addTone(samples, sampleRate, {
      start: rng() * (durationSeconds - 0.3),
      duration: 0.18 + rng() * 0.25,
      freq: midiToFreq(rootMidi + 24 + scaleChoice + jump),
      amplitude: 0.01 + saturation * 0.01,
      waveform: "bell",
      attack: 0.004,
      release: 0.2 + rng() * 0.3,
    });
  }

  applyDelay(samples, sampleRate, 0.33, 0.22);
  applyDelay(samples, sampleRate, 0.67, 0.12);
  fadeEdges(samples, sampleRate, 2.0);

  const audioBlob = wavBlobFromSamples(samples, sampleRate);
  const audioUrl = URL.createObjectURL(audioBlob);

  return {
    title: chooseTitleClient(brightness, warmth, edgeDensity),
    mood: getMoodLabel(analysis),
    description: `目前未連接 Python 服務，已改用瀏覽器本地合成。根據「${sceneSummary}」的畫面印象，音樂採用 ${scaleData.name} 調性色彩與 ${tempoBpm} BPM 的緩行節奏，生成約 30 秒的新古典純音樂。`,
    analysis: {
      brightness,
      saturation,
      warmth,
      contrast,
      edge_density: edgeDensity,
      palette,
      tempo_bpm: tempoBpm,
      scale_name: scaleData.name,
      duration_seconds: durationSeconds,
    },
    analysis_source_label: "瀏覽器本地生成",
    audio_url: audioUrl,
    download_name: "neoclassical-photo-track-browser.wav",
    status_text: "Python 服務未連上，已改用瀏覽器本地生成新古典純音樂。",
  };
}

function preparePlayableAudio(result) {
  if (currentAudioObjectUrl && currentAudioObjectUrl.startsWith("blob:")) {
    URL.revokeObjectURL(currentAudioObjectUrl);
  }

  if (result.audio_url) {
    currentAudioObjectUrl = result.audio_url;
    return result.audio_url;
  }

  if (result.audio_base64) {
    const blob = base64ToWavBlob(result.audio_base64);
    currentAudioObjectUrl = URL.createObjectURL(blob);
    return currentAudioObjectUrl;
  }

  throw new Error("找不到可播放的音訊資料");
}

function base64ToWavBlob(base64) {
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let index = 0; index < binary.length; index += 1) {
    bytes[index] = binary.charCodeAt(index);
  }
  return new Blob([bytes], { type: "audio/wav" });
}

async function setupInlinePlayback(result) {
  const arrayBuffer = await extractAudioArrayBuffer(result);
  const context = getAudioContext();
  const decoded = await decodeAudio(context, arrayBuffer);
  currentAudioBuffer = decoded;
  playInlineButton.disabled = false;
  stopInlineButton.disabled = false;
}

async function extractAudioArrayBuffer(result) {
  if (result.audio_base64) {
    return base64ToArrayBuffer(result.audio_base64);
  }

  if (result.audio_url) {
    const response = await fetch(result.audio_url);
    return await response.arrayBuffer();
  }

  throw new Error("缺少音訊資料");
}

function base64ToArrayBuffer(base64) {
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let index = 0; index < binary.length; index += 1) {
    bytes[index] = binary.charCodeAt(index);
  }
  return bytes.buffer;
}

function getAudioContext() {
  if (!audioContext) {
    const Context = window.AudioContext || window.webkitAudioContext;
    if (!Context) {
      throw new Error("此瀏覽器不支援 Web Audio");
    }
    audioContext = new Context();
  }
  return audioContext;
}

async function decodeAudio(context, arrayBuffer) {
  const copy = arrayBuffer.slice(0);
  return await context.decodeAudioData(copy);
}

async function playInlineAudio() {
  if (!currentAudioBuffer) {
    statusText.textContent = "還沒有可播放的音樂。";
    return;
  }

  const context = getAudioContext();
  if (context.state === "suspended") {
    await context.resume();
  }

  stopInlinePlayback();

  currentSourceNode = context.createBufferSource();
  currentSourceNode.buffer = currentAudioBuffer;
  currentSourceNode.connect(context.destination);
  currentSourceNode.onended = () => {
    currentSourceNode = null;
  };
  currentSourceNode.start(0);
  statusText.textContent = "正在網頁中直接播放音樂。";
}

function stopInlinePlayback() {
  if (currentSourceNode) {
    currentSourceNode.stop();
    currentSourceNode.disconnect();
    currentSourceNode = null;
  }
}

playInlineButton.addEventListener("click", () => {
  playInlineAudio().catch((error) => {
    console.error(error);
    statusText.textContent = "網頁直接播放失敗，請再試一次或下載 WAV。";
  });
});

stopInlineButton.addEventListener("click", () => {
  stopInlinePlayback();
  statusText.textContent = "已停止網頁播放。";
});

function chooseScaleClient(brightness, saturation, warmth, edgeDensity, contrast) {
  if (brightness > 0.72 && saturation < 0.34) {
    return { name: "Lydian", scale: [0, 2, 4, 6, 7, 9, 11] };
  }
  if (edgeDensity < 0.1 && contrast < 0.18) {
    return { name: "Major", scale: [0, 2, 4, 5, 7, 9, 11] };
  }
  if (warmth < -0.06) {
    return { name: "Dorian", scale: [0, 2, 3, 5, 7, 9, 10] };
  }
  if (contrast > 0.22) {
    return { name: "Natural Minor", scale: [0, 2, 3, 5, 7, 8, 10] };
  }
  return { name: "Major Pentatonic", scale: [0, 2, 4, 7, 9] };
}

function buildProgressionClient(scale, rng, contrast, verticalBalance) {
  let baseSteps = [0, 3, 4, 1];
  if (scale.length < 5) {
    baseSteps = [0, 2, 3, 1];
  }
  if (contrast > 0.28) {
    baseSteps[2] = Math.min(scale.length - 1, baseSteps[2] + 1);
  }
  if (verticalBalance > 0.08) {
    [baseSteps[1], baseSteps[2]] = [baseSteps[2], baseSteps[1]];
  }
  if (rng() > 0.5) {
    baseSteps = baseSteps.slice(1).concat(baseSteps[0]);
  }
  return baseSteps.flatMap((step) => Array(3).fill(scale[step % scale.length]));
}

function addTone(samples, sampleRate, config) {
  const startIndex = Math.max(0, Math.floor(config.start * sampleRate));
  const length = Math.max(1, Math.floor(config.duration * sampleRate));
  const endIndex = Math.min(samples.length, startIndex + length);

  for (let index = startIndex; index < endIndex; index += 1) {
    const t = (index - startIndex) / sampleRate;
    const env = envelope(t, config.duration, config.attack, config.release);
    let localFreq = config.freq;
    if (config.vibrato) {
      localFreq *= 1 + config.vibrato * Math.sin(2 * Math.PI * config.vibratoRate * t);
    }
    let value = oscillator(2 * Math.PI * localFreq * t, config.waveform);
    if (config.tremolo) {
      value *= 1 + config.tremolo * Math.sin(2 * Math.PI * config.tremoloRate * t);
    }
    samples[index] += value * config.amplitude * env;
  }
}

function oscillator(phase, waveform) {
  if (waveform === "triangle") {
    return (2 / Math.PI) * Math.asin(Math.sin(phase));
  }
  if (waveform === "bell") {
    return (
      Math.sin(phase) +
      0.45 * Math.sin(phase * 2.01) +
      0.2 * Math.sin(phase * 3.97)
    ) / 1.65;
  }
  return Math.sin(phase);
}

function envelope(t, duration, attack, release) {
  if (t < attack) {
    return t / Math.max(attack, 1e-6);
  }
  if (t > Math.max(attack, duration - release)) {
    return Math.max(0, (duration - t) / Math.max(release, 1e-6));
  }
  return 1;
}

function applyDelay(samples, sampleRate, delaySeconds, feedback) {
  const delaySamples = Math.floor(delaySeconds * sampleRate);
  for (let index = delaySamples; index < samples.length; index += 1) {
    samples[index] += samples[index - delaySamples] * feedback;
  }
}

function fadeEdges(samples, sampleRate, seconds) {
  const fadeSamples = Math.floor(seconds * sampleRate);
  for (let index = 0; index < Math.min(fadeSamples, samples.length); index += 1) {
    const gain = index / Math.max(1, fadeSamples);
    samples[index] *= gain;
    samples[samples.length - index - 1] *= gain;
  }
}

function wavBlobFromSamples(samples, sampleRate) {
  let peak = 1e-6;
  for (const value of samples) {
    peak = Math.max(peak, Math.abs(value));
  }
  const gain = 0.9 / peak;
  const pcm = new Int16Array(samples.length);
  for (let index = 0; index < samples.length; index += 1) {
    const clipped = Math.max(-1, Math.min(1, samples[index] * gain));
    pcm[index] = Math.floor(clipped * 32767);
  }

  const buffer = new ArrayBuffer(44 + pcm.length * 2);
  const view = new DataView(buffer);
  writeAscii(view, 0, "RIFF");
  view.setUint32(4, 36 + pcm.length * 2, true);
  writeAscii(view, 8, "WAVE");
  writeAscii(view, 12, "fmt ");
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, 1, true);
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * 2, true);
  view.setUint16(32, 2, true);
  view.setUint16(34, 16, true);
  writeAscii(view, 36, "data");
  view.setUint32(40, pcm.length * 2, true);

  let offset = 44;
  for (const sample of pcm) {
    view.setInt16(offset, sample, true);
    offset += 2;
  }
  return new Blob([buffer], { type: "audio/wav" });
}

function writeAscii(view, offset, text) {
  for (let index = 0; index < text.length; index += 1) {
    view.setUint8(offset + index, text.charCodeAt(index));
  }
}

function midiToFreq(midiNote) {
  return 440 * 2 ** ((midiNote - 69) / 12);
}

function hashString(input) {
  let hash = 2166136261;
  for (let index = 0; index < input.length; index += 1) {
    hash ^= input.charCodeAt(index);
    hash = Math.imul(hash, 16777619);
  }
  return hash >>> 0;
}

function createRng(seed) {
  let state = seed || 1;
  return () => {
    state = (1664525 * state + 1013904223) >>> 0;
    return state / 4294967296;
  };
}

function clampNumber(value, min, max) {
  return Math.max(min, Math.min(max, value));
}

function chooseTitleClient(brightness, warmth, edgeDensity) {
  if (brightness > 0.7) {
    return "晨光室內曲";
  }
  if (warmth > 0.12) {
    return "暖霧練習曲";
  }
  if (edgeDensity > 0.16) {
    return "夜紋小奏鳴";
  }
  return "靜色小夜曲";
}
