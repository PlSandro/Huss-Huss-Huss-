from huss.body import Body
from huss.config import Config
from huss.gestures import Dab, GestureDetector, Swipe


def make_body(lw=(300, 400), rw=(500, 400), nose=(400, 200), visible=True):
    sh = {"Left": (350, 300), "Right": (450, 300)}  # shoulder width = 100 px
    return Body(nose=nose, shoulders=sh, elbows=dict(sh), wrists={"Left": lw, "Right": rw},
                hand_boxes={"Left": (0, 0, 1, 1), "Right": (0, 0, 1, 1)},
                visible={"Left": visible, "Right": visible})


def run(det, positions, dt=1 / 30):
    events = []
    for i, (lw, rw) in enumerate(positions):
        events += det.update(make_body(lw, rw), i * dt)
    return events


def test_still_body_has_no_events():
    det = GestureDetector(Config())
    assert run(det, [((300, 400), (500, 400))] * 30) == []
    assert det.stats.max_speed == 0


def test_fast_horizontal_move_is_a_swipe():
    cfg = Config(speed_smoothing=0)
    det = GestureDetector(cfg)
    # right wrist moves 30 px/frame at 30 fps = 900 px/s = 9 shoulders/s
    pos = [((300, 400), (500 + 30 * i, 400)) for i in range(6)]
    ev = [e for e in run(det, pos) if isinstance(e, Swipe)]
    assert len(ev) == 1  # cooldown prevents repeats
    assert ev[0].hand == "Right" and ev[0].direction == "right"
    assert abs(ev[0].speed - 9.0) < 1e-6
    assert det.stats.halves == 1 and abs(det.stats.best - 9.0) < 1e-6


def test_vertical_move_is_not_a_swipe():
    det = GestureDetector(Config(speed_smoothing=0))
    pos = [((300, 400 - 30 * i), (500, 400)) for i in range(6)]
    assert not [e for e in run(det, pos) if isinstance(e, Swipe)]


def test_slow_move_is_not_a_swipe():
    det = GestureDetector(Config(speed_smoothing=0))
    pos = [((300 - 5 * i, 400), (500, 400)) for i in range(20)]  # 1.5 sh/s
    assert run(det, pos) == []


def test_cooldown_allows_second_swipe_later():
    det = GestureDetector(Config(speed_smoothing=0, swipe_cooldown=0.3))
    pos = [((300, 400), (500 + 30 * i, 400)) for i in range(15)]  # 0.5 s of motion
    assert len([e for e in run(det, pos) if isinstance(e, Swipe)]) == 2


def test_lost_body_resets_motion():
    det = GestureDetector(Config(speed_smoothing=0))
    det.update(make_body(rw=(500, 400)), 0.0)
    det.update(None, 0.03)
    # big jump after re-detection must not count as a swipe
    assert det.update(make_body(rw=(900, 400)), 0.06) == []


def test_dab_detected_once_with_cooldown():
    det = GestureDetector(Config())
    # left wrist at the face, right arm stretched up-right
    body = make_body(lw=(410, 210), rw=(560, 200))
    ev = det.update(body, 0.0)
    assert any(isinstance(e, Dab) and e.side == "Right" for e in ev)
    assert not any(isinstance(e, Dab) for e in det.update(body, 0.1))
    assert det.stats.dabs == 1


def test_arms_down_is_not_a_dab():
    det = GestureDetector(Config())
    assert det.update(make_body(lw=(330, 500), rw=(470, 500)), 0.0) == []
