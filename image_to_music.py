import hashlib
import math
import random
import wave
from array import array
from io import BytesIO
from pathlib import Path

from PIL import Image


SAMPLE_RATE = 22050
TRACK_SECONDS = 30


def analyze_image(image: Image.Image):
    image = image.convert("RGB").resize((160, 160))
    width, height = image.size
    pixels = list(image.getdata())

    total_brightness = 0.0
    total_saturation = 0.0
    total_warmth = 0.0
    total_contrast_seed = 0.0
    left_energy = 0.0
    right_energy = 0.0
    top_energy = 0.0
    bottom_energy = 0.0
    palette_counts = {}
    luminance_grid = [[0.0 for _ in range(width)] for _ in range(height)]

    for y in range(height):
        for x in range(width):
            r, g, b = pixels[y * width + x]
            brightness = (0.2126 * r + 0.7152 * g + 0.0722 * b) / 255
            maximum = max(r, g, b)
            minimum = min(r, g, b)
            saturation = 0 if maximum == 0 else (maximum - minimum) / maximum

            total_brightness += brightness
            total_saturation += saturation
            total_warmth += (r - b) / 255
            total_contrast_seed += brightness * brightness
            luminance_grid[y][x] = brightness

            if x < width / 2:
                left_energy += brightness
            else:
                right_energy += brightness

            if y < height / 2:
                top_energy += brightness
            else:
                bottom_energy += brightness

            bucket = f"{round(r / 32)}-{round(g / 32)}-{round(b / 32)}"
            palette_counts[bucket] = palette_counts.get(bucket, 0) + 1

    edge_hits = 0
    for y in range(height - 1):
        for x in range(width - 1):
            diff_x = abs(luminance_grid[y][x] - luminance_grid[y][x + 1])
            diff_y = abs(luminance_grid[y][x] - luminance_grid[y + 1][x])
            if diff_x + diff_y > 0.2:
                edge_hits += 1

    pixel_count = width * height
    brightness = total_brightness / pixel_count
    saturation = total_saturation / pixel_count
    warmth = total_warmth / pixel_count
    contrast = math.sqrt(max(0, total_contrast_seed / pixel_count - brightness * brightness))
    edge_density = edge_hits / ((width - 1) * (height - 1))
    horizontal_balance = (right_energy - left_energy) / max(1e-6, left_energy + right_energy)
    vertical_balance = (bottom_energy - top_energy) / max(1e-6, top_energy + bottom_energy)
    palette = [
        bucket_to_hex(bucket)
        for bucket, _count in sorted(palette_counts.items(), key=lambda item: item[1], reverse=True)[:4]
    ]

    return {
        "brightness": round(brightness, 4),
        "saturation": round(saturation, 4),
        "warmth": round(warmth, 4),
        "contrast": round(contrast, 4),
        "edge_density": round(edge_density, 4),
        "horizontal_balance": round(horizontal_balance, 4),
        "vertical_balance": round(vertical_balance, 4),
        "palette": palette,
        "scene_hint": describe_scene(brightness, saturation, warmth, edge_density),
    }


def bucket_to_hex(bucket):
    r, g, b = [min(255, int(value) * 32) for value in bucket.split("-")]
    return f"#{r:02x}{g:02x}{b:02x}"


def describe_scene(brightness, saturation, warmth, edge_density):
    parts = []
    if brightness > 0.68:
        parts.append("整體偏明亮")
    elif brightness < 0.35:
        parts.append("整體偏幽暗")
    else:
        parts.append("明暗層次均衡")

    if saturation > 0.55:
        parts.append("色彩鮮明")
    elif saturation < 0.22:
        parts.append("色彩克制")
    else:
        parts.append("色彩柔和")

    if edge_density > 0.18:
        parts.append("畫面紋理豐富")
    else:
        parts.append("畫面流動平滑")

    if warmth > 0.08:
        parts.append("帶有溫暖氣息")
    elif warmth < -0.08:
        parts.append("偏冷靜清透")

    return "、".join(parts)


def choose_scale(brightness, saturation, warmth, edge_density, contrast):
    if brightness > 0.72 and saturation < 0.34:
        return "Lydian", [0, 2, 4, 6, 7, 9, 11]
    if edge_density < 0.1 and contrast < 0.18:
        return "Major", [0, 2, 4, 5, 7, 9, 11]
    if warmth < -0.06:
        return "Dorian", [0, 2, 3, 5, 7, 9, 10]
    if contrast > 0.22:
        return "Natural Minor", [0, 2, 3, 5, 7, 8, 10]
    return "Major Pentatonic", [0, 2, 4, 7, 9]


def build_progression(scale, rng, contrast, vertical_balance):
    base_steps = [0, 3, 4, 1]
    if len(scale) < 5:
        base_steps = [0, 2, 3, 1]
    if contrast > 0.28:
        base_steps[2] = min(len(scale) - 1, base_steps[2] + 1)
    if vertical_balance > 0.08:
        base_steps[1], base_steps[2] = base_steps[2], base_steps[1]
    if rng.random() > 0.5:
        base_steps = base_steps[1:] + base_steps[:1]
    return [scale[step % len(scale)] for step in base_steps for _ in range(3)]


def compose_score(features, prompt_style=""):
    brightness = clamp(features["brightness"], 0.0, 1.0)
    saturation = clamp(features["saturation"], 0.0, 1.0)
    warmth = clamp(features["warmth"], -1.0, 1.0)
    contrast = clamp(features["contrast"], 0.0, 1.0)
    edge_density = clamp(features["edge_density"], 0.0, 1.0)
    horizontal_balance = clamp(features["horizontal_balance"], -1.0, 1.0)
    vertical_balance = clamp(features["vertical_balance"], -1.0, 1.0)
    palette = features["palette"]
    scene_hint = features["scene_hint"]

    seed_input = f"{scene_hint}|{palette}|{prompt_style}|{brightness}|{saturation}|{warmth}|{contrast}|{edge_density}"
    seed = int(hashlib.sha256(seed_input.encode("utf-8")).hexdigest()[:16], 16)
    rng = random.Random(seed)

    scale_name, scale = choose_scale(brightness, saturation, warmth, edge_density, contrast)
    tempo_bpm = int(58 + brightness * 22 + saturation * 12 + edge_density * 14)
    root_midi = max(45, min(64, 52 + int(((warmth + 1) / 2) * 8) + int(horizontal_balance * 3)))

    return {
        "title": choose_title(brightness, warmth, edge_density),
        "mood": choose_mood(brightness, saturation, warmth, edge_density),
        "description": (
            f"根據「{scene_hint}」的畫面印象，這段音樂以 {scale_name} 調性色彩鋪開，"
            f"用約 {tempo_bpm} BPM 的緩行脈動，組成偏鋼琴與弦樂感的新古典純音樂。"
            f"另外加入風格提示：{prompt_style or '新古典、純音樂、鋼琴與柔和弦樂'}。"
        ),
        "analysis": {
            **features,
            "tempo_bpm": tempo_bpm,
            "scale_name": scale_name,
            "duration_seconds": TRACK_SECONDS,
            "root_midi": root_midi,
        },
        "music": {
            "rng_seed": seed,
            "tempo_bpm": tempo_bpm,
            "root_midi": root_midi,
            "scale": scale,
            "progression": build_progression(scale, rng, contrast, vertical_balance),
            "brightness": brightness,
            "saturation": saturation,
            "warmth": warmth,
            "contrast": contrast,
            "edge_density": edge_density,
            "horizontal_balance": horizontal_balance,
        },
    }


def render_wav_bytes(score):
    music = score["music"]
    rng = random.Random(music["rng_seed"])
    total_samples = SAMPLE_RATE * TRACK_SECONDS
    samples = array("f", [0.0]) * total_samples

    tempo = music["tempo_bpm"]
    beat_seconds = 60.0 / tempo
    root = music["root_midi"]
    scale = music["scale"]
    progression = music["progression"]

    for bar_index, scale_degree in enumerate(progression):
        start = bar_index * 2.5
        chord_root = midi_to_freq(root + scale_degree)
        chord_intervals = [0, 7, 12 + (4 if len(scale) > 5 else 3), 19]

        for note_index, interval in enumerate(chord_intervals):
            add_tone(
                samples=samples,
                start=start,
                duration=4.4,
                freq=chord_root * (2 ** (interval / 12)),
                amplitude=0.072 - note_index * 0.008 + music["saturation"] * 0.01,
                waveform="sine",
                attack=0.9,
                release=2.4,
                tremolo=0.02 + music["edge_density"] * 0.08,
                tremolo_rate=0.1 + note_index * 0.04,
            )

            if note_index < 2:
                add_tone(
                    samples=samples,
                    start=start + 0.02 * note_index,
                    duration=3.8,
                    freq=chord_root * (2 ** (interval / 12)),
                    amplitude=0.028 - note_index * 0.004,
                    waveform="triangle",
                    attack=0.03,
                    release=0.9,
                )

    note_count = int(TRACK_SECONDS / max(0.45, beat_seconds / 1.2))
    step_time = TRACK_SECONDS / note_count
    for index in range(note_count):
        if rng.random() > min(0.82, 0.32 + music["edge_density"] * 0.45):
            continue

        degree = scale[index % len(scale)]
        leap = rng.choice([0, 2, 4, 7])
        midi = root + 12 + degree + leap
        if index % 6 == 0 and music["contrast"] > 0.18:
            midi += 2

        add_tone(
            samples=samples,
            start=index * step_time + math.sin(index * 0.7) * (0.04 + abs(music["horizontal_balance"]) * 0.08) * beat_seconds,
            duration=0.8 + rng.random() * 0.55,
            freq=midi_to_freq(midi),
            amplitude=0.048 + music["brightness"] * 0.014,
            waveform="triangle",
            attack=0.01,
            release=0.5,
            vibrato=0.0008 + music["saturation"] * 0.0015,
            vibrato_rate=4.0 + rng.random() * 1.1,
        )

    bass_events = int(TRACK_SECONDS / max(1.8, beat_seconds * 2.8))
    for index in range(bass_events):
        degree = progression[index % len(progression)]
        add_tone(
            samples=samples,
            start=index * (TRACK_SECONDS / bass_events),
            duration=1.8,
            freq=midi_to_freq(root - 12 + degree),
            amplitude=0.05,
            waveform="sine",
            attack=0.02,
            release=0.9,
        )

    sparkle_events = int(TRACK_SECONDS * (0.4 + (0.08 + music["saturation"] * 0.18)))
    for _ in range(sparkle_events):
        add_tone(
            samples=samples,
            start=rng.random() * (TRACK_SECONDS - 0.3),
            duration=0.18 + rng.random() * 0.25,
            freq=midi_to_freq(root + 24 + rng.choice(scale) + rng.choice([0, 7, 12])),
            amplitude=0.01 + music["saturation"] * 0.01,
            waveform="bell",
            attack=0.004,
            release=0.2 + rng.random() * 0.3,
        )

    apply_delay(samples, 0.33, 0.22)
    apply_delay(samples, 0.67, 0.12)
    fade_edges(samples, 2.0)

    pcm = normalize_to_pcm(samples)
    buffer = BytesIO()
    with wave.open(buffer, "wb") as wav_file:
        wav_file.setnchannels(1)
        wav_file.setsampwidth(2)
        wav_file.setframerate(SAMPLE_RATE)
        wav_file.writeframes(pcm.tobytes())
    return buffer.getvalue()


def save_wav_file(wav_bytes, output_path):
    path = Path(output_path)
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_bytes(wav_bytes)
    return str(path)


def add_tone(
    samples,
    start,
    duration,
    freq,
    amplitude,
    waveform="sine",
    attack=0.02,
    release=0.2,
    tremolo=0.0,
    tremolo_rate=0.0,
    vibrato=0.0,
    vibrato_rate=0.0,
):
    start_index = max(0, int(start * SAMPLE_RATE))
    length = max(1, int(duration * SAMPLE_RATE))
    end_index = min(len(samples), start_index + length)

    for index in range(start_index, end_index):
        t = (index - start_index) / SAMPLE_RATE
        env = envelope(t, duration, attack, release)
        local_freq = freq
        if vibrato:
            local_freq *= 1.0 + vibrato * math.sin(2 * math.pi * vibrato_rate * t)
        phase = 2 * math.pi * local_freq * t
        value = oscillator(phase, waveform)
        if tremolo:
            value *= 1.0 + tremolo * math.sin(2 * math.pi * tremolo_rate * t)
        samples[index] += value * amplitude * env


def oscillator(phase, waveform):
    if waveform == "triangle":
        return (2 / math.pi) * math.asin(math.sin(phase))
    if waveform == "bell":
        return (math.sin(phase) + 0.45 * math.sin(phase * 2.01) + 0.2 * math.sin(phase * 3.97)) / 1.65
    return math.sin(phase)


def envelope(t, duration, attack, release):
    if t < attack:
        return t / max(attack, 1e-6)
    if t > max(attack, duration - release):
        return max(0.0, (duration - t) / max(release, 1e-6))
    return 1.0


def apply_delay(samples, delay_seconds, feedback):
    delay_samples = int(delay_seconds * SAMPLE_RATE)
    for index in range(delay_samples, len(samples)):
        samples[index] += samples[index - delay_samples] * feedback


def fade_edges(samples, seconds):
    fade_samples = int(seconds * SAMPLE_RATE)
    for index in range(min(fade_samples, len(samples))):
        gain = index / max(1, fade_samples)
        samples[index] *= gain
        samples[-index - 1] *= gain


def normalize_to_pcm(samples):
    peak = max(max(samples), abs(min(samples)), 1e-6)
    gain = 0.9 / peak
    pcm = array("h")
    for value in samples:
        clipped = max(-1.0, min(1.0, value * gain))
        pcm.append(int(clipped * 32767))
    return pcm


def midi_to_freq(midi_note):
    return 440.0 * (2 ** ((midi_note - 69) / 12))


def clamp(value, lower, upper):
    return max(lower, min(upper, value))


def choose_title(brightness, warmth, edge_density):
    if brightness > 0.7:
        return "晨光室內曲"
    if warmth > 0.12:
        return "暖霧練習曲"
    if edge_density > 0.16:
        return "夜紋小奏鳴"
    return "靜色小夜曲"


def choose_mood(brightness, saturation, warmth, edge_density):
    if brightness > 0.65 and saturation > 0.45:
        return "明亮新古典"
    if warmth < -0.08:
        return "冷霧室內樂"
    if edge_density > 0.18:
        return "紋理敘事感"
    return "柔和極簡"


def generate_music_payload(image, prompt_style=""):
    features = analyze_image(image)
    score = compose_score(features, prompt_style)
    wav_bytes = render_wav_bytes(score)
    return {
        "title": score["title"],
        "mood": score["mood"],
        "description": score["description"],
        "analysis": score["analysis"],
        "analysis_source_label": "Python 圖像分析與合成",
        "audio_bytes": wav_bytes,
        "download_name": "neoclassical-photo-track.wav",
        "status_text": "音樂已生成，可以直接播放或下載。",
    }
