import numpy as np

from app.dsp import HOP, NBANDS, Analyzer, suggest_sa, yin


def tone(f, sr, secs, harmonics=8):
    t = np.arange(int(sr * secs)) / sr
    return sum(0.3 / h * np.sin(2 * np.pi * f * h * t) for h in range(1, harmonics + 1)).astype(np.float32)


def test_yin_guitar_range():
    sr = 48000
    for f in (82.41, 110.0, 146.83, 329.63, 659.25):
        f0, conf = yin(tone(f, sr, 0.05), sr)
        assert abs(1200 * np.log2(f0 / f)) < 5, (f, f0)
        assert conf > 0.8


def test_frames_overtones_and_onsets():
    sr = 44100
    t = np.arange(sr * 3) / sr
    x = np.zeros_like(t)
    for onset in (0.5, 1.0, 1.5, 2.0, 2.5):
        m = t >= onset
        tt = t[m] - onset
        x[m] += sum(0.3 / h * np.sin(2 * np.pi * 146.83 * h * tt) for h in range(1, 9)) * np.exp(-tt * 4)
    a = Analyzer(sr)
    frames = [a.process(x[i * HOP:(i + 1) * HOP]) for i in range(len(x) // HOP)]
    assert all(len(f["spec"]) == NBANDS for f in frames)
    onsets = [f["onset"]["t"] for f in frames if f["onset"]]
    assert len(onsets) == 5
    assert np.allclose(np.diff(onsets), 0.5, atol=0.03)
    voiced = [f for f in frames if f["f0"] > 0]
    assert voiced
    ot = voiced[len(voiced) // 2]["ot"]
    assert [k for k, _, _ in ot[:4]] == [1, 2, 3, 4]
    assert all(abs(c) < 10 for _, _, c in ot[:6])


def test_silence_has_no_pitch_or_onsets():
    a = Analyzer(48000)
    rng = np.random.default_rng(0)
    for _ in range(100):
        f = a.process((rng.standard_normal(HOP) * 1e-5).astype(np.float32))
        assert f["f0"] == 0 and f["onset"] is None


def test_suggest_sa_prefers_tonic_with_pa():
    d, a = 146.83, 220.0
    f0s = np.array([d] * 60 + [a] * 40 + [164.81] * 20)
    assert suggest_sa(f0s, np.ones(len(f0s)))["pc"] == 2  # D


def test_chroma_and_bass_of_a_strummed_chord():
    sr = 48000
    t = np.arange(sr) / sr
    am = [110.0, 164.81, 220.0, 261.63, 329.63]  # open A minor: A E A C E
    x = sum(sum(0.2 / h * np.sin(2 * np.pi * f * h * t) for h in range(1, 8)) for f in am).astype(np.float32)
    a = Analyzer(sr)
    for i in range(20):
        fr = a.process(x[i * HOP:(i + 1) * HOP])
    c = fr["chroma"]
    strong = {i for i, v in enumerate(c) if v > 0.4}
    assert strong == {9, 0, 4}  # A, C, E
    assert fr["bass"] == 9
