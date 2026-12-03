import random

import numpy as np

from huss.audio import synth_huss
from huss.effects import PopSystem, draw_text_fx


def test_pops_expire_and_are_capped():
    ps = PopSystem(life=1.0, max_pops=5, rng=random.Random(1))
    for i in range(8):
        ps.spawn(100, 100, 0.0, direction=1)
    assert len(ps.pops) == 5
    ps.update(0.5, 0.5)
    assert len(ps.pops) == 5
    ps.update(1.01, 0.51)
    assert ps.pops == []


def test_pop_fades_out():
    ps = PopSystem(life=1.0, rng=random.Random(0))
    p = ps.spawn(0, 0, 0.0)
    assert p.alpha(0.1) == 1.0 and 0 < p.alpha(0.9) < 1 and p.alpha(1.0) == 0


def test_draw_text_fx_paints_and_clips():
    frame = np.zeros((200, 300, 3), np.uint8)
    draw_text_fx(frame, "HUSS", (150, 100), 2.0, (150, 255, 120), angle=20)
    assert frame.any()
    edge = np.zeros((200, 300, 3), np.uint8)
    draw_text_fx(edge, "HUSS", (-10, 5), 2.0, (255, 0, 255))  # partly off-screen: no crash
    draw_text_fx(edge, "HUSS", (5000, 5000), 2.0, (255, 0, 255))  # fully off-screen


def test_synth_huss():
    s = synth_huss()
    assert s.dtype == np.int16 and len(s) > 10000 and np.abs(s).max() > 20000
