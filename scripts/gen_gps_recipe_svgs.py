"""Generate the SVG figures for the GPS downsampling cookbook recipe.

The figures compare SDT with distance sampling on a hand-designed truck
route: city blocks, a roundabout, a motorway, a 20 minute stop, and a city
finish, with one GPS ping every 10 seconds and about 1.5 m of jitter.

Which rows each method keeps comes from running the recipe's own queries on
a QuestDB server. That result is stored next to this script, so the SVGs can
be redrawn without a server:

    python3 scripts/gen_gps_recipe_svgs.py             # draw from saved data
    python3 scripts/gen_gps_recipe_svgs.py --refresh   # rerun the queries
                                                       # on localhost:9000

Palette, sizing, and light/dark handling follow gen_subsample_svgs.py.
"""

import json
import math
import os
import random
import sys
import time
import urllib.parse
import urllib.request

HERE = os.path.dirname(os.path.abspath(__file__))
DATA = os.path.join(HERE, "gen_gps_recipe_svgs.data.json")
OUT_DIR = os.path.join(HERE, "..", "static", "images", "docs", "gps-downsampling")

LAT0, LON0 = 25.0, 75.0
M_PER_DEG = 111320.0
DAY = "2026-11-25"
PING_S = 10
STOP_S = 20 * 60
EVERY_M = 250
SPACINGS = (25, 50, 100, 250, 500)


# ------------------------------------------------------------------ route
def kmh(v):
    return v / 3.6


def arc(cx, cy, r, a0, a1, n):
    return [(cx + r * math.cos(math.radians(a0 + (a1 - a0) * i / n)),
             cy + r * math.sin(math.radians(a0 + (a1 - a0) * i / n)))
            for i in range(n + 1)]


# Legs as (polyline in local meters, speed in m/s). x is east, y is north.
BEFORE_STOP = [
    ([(0, 0), (0, 700), (600, 700), (600, 1200)], kmh(35)),            # city blocks
    (arc(600, 1260, 60, -90, 180, 12), kmh(20)),                       # roundabout
    ([(540, 1260), (400, 1450), (700, 1650)], kmh(50)),                # slip road
    ([(700, 1650)] + arc(4200, -1350, 4500, 132, 75, 24)[1:]
     + [(7150, 3000)], kmh(90)),                                       # motorway
]
STOP_XY = (7150.0, 3000.0)
AFTER_STOP = [
    ([(7150, 3000), (7400, 3000), (7400, 3600), (8200, 3600)], kmh(35)),  # city
]


def walk(legs, out):
    carry = 0.0  # seconds since the last ping at the start of a segment
    for pts, v in legs:
        for (x0, y0), (x1, y1) in zip(pts, pts[1:]):
            seg_t = math.hypot(x1 - x0, y1 - y0) / v
            s = PING_S - carry
            while s <= seg_t:
                f = s / seg_t
                out.append((x0 + (x1 - x0) * f, y0 + (y1 - y0) * f, v))
                s += PING_S
            carry = (carry + seg_t) % PING_S


def build_rows():
    random.seed(7)
    pings = [(0.0, 0.0, 0.0)]
    walk(BEFORE_STOP, pings)
    pings += [(STOP_XY[0], STOP_XY[1], 0.0)] * (STOP_S // PING_S)
    walk(AFTER_STOP, pings)
    rows, route_m = [], 0.0
    for i, (x, y, v) in enumerate(pings):
        if i:
            route_m += math.hypot(x - pings[i - 1][0], y - pings[i - 1][1])
        jx, jy = random.gauss(0, 1.5), random.gauss(0, 1.5)
        secs = 8 * 3600 + i * PING_S
        rows.append({
            "i": i,
            "ts": f"{DAY}T{secs // 3600:02d}:{secs // 60 % 60:02d}:{secs % 60:02d}.000000Z",
            "t_min": i * PING_S / 60,
            "x": x, "y": y, "route_m": route_m, "speed": round(v * 3.6, 1),
            "lat": LAT0 + (y + jy) / M_PER_DEG,
            "lon": LON0 + (x + jx) / (M_PER_DEG * math.cos(math.radians(LAT0))),
        })
    return rows


# ---------------------------------------------------------------- queries
SDT_SQL = """
DECLARE
  @day := '{day}',
  @ref_lat := 25.0,
  @lon_factor := cos(radians(@ref_lat)),
  @tol := 5
WITH flagged AS (
  SELECT ts, truck_id, lat, lon, speed,
    sdt(ts, lat * 111320.0, @tol)
      OVER (PARTITION BY truck_id ORDER BY ts) AS keep_y,
    sdt(ts, lon * 111320.0 * @lon_factor, @tol)
      OVER (PARTITION BY truck_id ORDER BY ts) AS keep_x
  FROM gps_fig
  WHERE ts IN @day
)
SELECT ts FROM flagged WHERE keep_x OR keep_y
"""

DIST_SQL = """
DECLARE
  @day := '{day}',
  @every_m := {every}
WITH steps AS (
  SELECT ts, truck_id, lat, lon, speed,
    lag(lat) OVER (PARTITION BY truck_id ORDER BY ts) AS prev_lat,
    lag(lon) OVER (PARTITION BY truck_id ORDER BY ts) AS prev_lon
  FROM gps_fig
  WHERE ts IN @day
),
travelled AS (
  SELECT ts, truck_id, lat, lon, speed,
    sum(coalesce(geo_distance_meters(prev_lat, prev_lon, lat, lon), 0))
      OVER (PARTITION BY truck_id ORDER BY ts) AS dist_m
  FROM steps
),
buckets AS (
  SELECT ts, truck_id, lat, lon, speed,
    floor(dist_m / @every_m) AS bucket,
    lag(floor(dist_m / @every_m))
      OVER (PARTITION BY truck_id ORDER BY ts) AS prev_bucket
  FROM travelled
)
SELECT ts FROM buckets WHERE prev_bucket IS NULL OR bucket <> prev_bucket
"""


def q(sql):
    url = "http://localhost:9000/exec?" + urllib.parse.urlencode({"query": sql})
    with urllib.request.urlopen(url, timeout=120) as r:
        body = json.load(r)
    if "error" in body:
        raise SystemExit(f"{body['error']}\n{sql}")
    return body


def refresh():
    rows = build_rows()
    q("DROP TABLE IF EXISTS gps_fig")
    q("CREATE TABLE gps_fig (ts TIMESTAMP, truck_id SYMBOL, lat DOUBLE, "
      "lon DOUBLE, speed DOUBLE) TIMESTAMP(ts) PARTITION BY DAY")
    try:
        for k in range(0, len(rows), 200):
            vals = ",".join(f"('{r['ts']}','TRK-001',{r['lat']!r},{r['lon']!r},{r['speed']})"
                            for r in rows[k:k + 200])
            q(f"INSERT INTO gps_fig VALUES {vals}")
        # WAL tables apply inserts asynchronously: wait until every row is visible.
        for _ in range(100):
            if q("SELECT count() FROM gps_fig")["dataset"][0][0] == len(rows):
                break
            time.sleep(0.1)
        else:
            raise SystemExit("gps_fig rows did not become visible")
        by_ts = {r["ts"]: r["i"] for r in rows}

        def kept(sql):
            return sorted(by_ts[d[0]] for d in q(sql)["dataset"])

        data = {
            "rows": rows,
            "sdt": kept(SDT_SQL.format(day=DAY)),
            "dist": {str(m): kept(DIST_SQL.format(day=DAY, every=m)) for m in SPACINGS},
        }
    finally:
        q("DROP TABLE gps_fig")
    with open(DATA, "w") as f:
        json.dump(data, f, separators=(",", ":"))
    return data


# ---------------------------------------------------------------- metrics
def worst_error(rows, idx):
    """Largest 2D distance between a ping's true position and the position
    rebuilt by linear interpolation in time between kept rows. Pings after
    the last kept row cannot be rebuilt and are reported separately."""
    worst = 0.0
    for a, b in zip(idx, idx[1:]):
        for r in rows[a:b + 1]:
            f = (r["i"] - a) / (b - a)
            x = rows[a]["x"] + f * (rows[b]["x"] - rows[a]["x"])
            y = rows[a]["y"] + f * (rows[b]["y"] - rows[a]["y"])
            worst = max(worst, math.hypot(x - r["x"], y - r["y"]))
    return worst, len(rows) - 1 - idx[-1]


# ---------------------------------------------------------------- drawing
PINK = "#e289a4"
CYAN = "#0cc0df"
GRAY = "#888"
PX_W = 1400

STYLE = f"""<style>
  .t {{ font-size: 12px; font-weight: 600; fill: {CYAN}; }}
  .l {{ font-size: 11px; fill: #64748b; }}
  .s {{ font-size: 9.5px; fill: #64748b; }}
  .ref {{ stroke: #bbb; stroke-width: 1.0; stroke-dasharray: 6 5; fill: none; }}
  .grid {{ stroke: #e5e7eb; stroke-width: 0.6; }}
  .axis {{ stroke: #ccc; stroke-width: 0.8; }}
  .stop {{ fill: #f1f5f9; }}
  .bar {{ stroke: #64748b; stroke-width: 1.2; }}
  @media (prefers-color-scheme: dark) {{
    .l, .s {{ fill: #b1b5d3; }}
    .ref {{ stroke: #555; }}
    .grid {{ stroke: #2a2a2a; }}
    .axis {{ stroke: #3a3a3a; }}
    .stop {{ fill: #1e2230; }}
    .bar {{ stroke: #b1b5d3; }}
  }}
</style>"""


def hdr(w, h, title, desc):
    return (f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 {w} {h}" '
            f'width="{PX_W}" height="{int(h * PX_W / w)}" '
            f'font-family="-apple-system, BlinkMacSystemFont, \'Segoe UI\', '
            f'Helvetica, Arial, sans-serif" role="img">\n'
            f'<title>{title}</title>\n<desc>{desc}</desc>\n{STYLE}\n')


def gen_maps(rows, sdt, dist):
    for r in rows:  # plot pings where the GPS reported them, jitter included
        r["px"] = (r["lon"] - LON0) * M_PER_DEG * math.cos(math.radians(LAT0))
        r["py"] = (r["lat"] - LAT0) * M_PER_DEG
    stop_idx = [r["i"] for r in rows if r["speed"] == 0 and r["i"] > 0]
    first, last = stop_idx[0], stop_idx[-1]
    sdt_err, _ = worst_error(rows, sdt)
    dist_err, dist_lost = worst_error(rows, dist)

    W = 600
    xmin, xmax, ymin, ymax = -300, 8500, -200, 3800
    sc = 560 / (xmax - xmin)
    panel_h = (ymax - ymin) * sc + 40
    H = int(3 * panel_h + 50)
    out = [hdr(W, H, "GPS track: raw pings, SDT, and one point every "
               f"{EVERY_M} m",
               f"Three maps of the same truck route. {len(rows)} raw pings. "
               f"SDT keeps {len(sdt)} rows and rebuilds the track within "
               f"{sdt_err:.0f} m. One point every {EVERY_M} m keeps {len(dist)} "
               f"rows, cuts corners, and is up to {dist_err:.0f} m off.")]

    def P(x, y, top):
        return (20 + (x - xmin) * sc, top + 22 + (ymax - y) * sc)

    def grid(top):
        g = []
        for gx in range(0, 9000, 1000):
            x0, y0 = P(gx, ymin, top)
            _, y1 = P(gx, ymax, top)
            g.append(f'<line class="grid" x1="{x0:.1f}" y1="{y0:.1f}" x2="{x0:.1f}" y2="{y1:.1f}"/>')
        for gy in range(0, 4000, 1000):
            x0, y0 = P(xmin, gy, top)
            x1, _ = P(xmax, gy, top)
            g.append(f'<line class="grid" x1="{x0:.1f}" y1="{y0:.1f}" x2="{x1:.1f}" y2="{y0:.1f}"/>')
        return "\n".join(g)

    def route(top):
        pts = " ".join("%.1f,%.1f" % P(r["x"], r["y"], top) for r in rows)
        return f'<polyline class="ref" points="{pts}"/>'

    def kept(idx, color, top):
        pts = " ".join("%.1f,%.1f" % P(rows[i]["px"], rows[i]["py"], top) for i in idx)
        dots = "\n".join('<circle cx="%.1f" cy="%.1f" r="3.2" fill="%s"/>'
                         % (*P(rows[i]["px"], rows[i]["py"], top), color) for i in idx)
        return (f'<polyline points="{pts}" fill="none" stroke="{color}" '
                f'stroke-width="2.0" stroke-linejoin="round"/>\n{dots}')

    def callout(top, text):
        sx, sy = P(rows[first]["x"], rows[first]["y"], top)
        return (f'<line class="bar" x1="{sx:.1f}" y1="{sy + 5:.1f}" x2="{sx - 30:.1f}" y2="{sy + 28:.1f}"/>'
                f'<text class="s" x="{sx - 34:.1f}" y="{sy + 32:.1f}" text-anchor="end">{text}</text>')

    top = 10
    out.append(f'<text class="t" x="20" y="{top + 12}">Raw: {len(rows)} pings, one every 10 s</text>')
    out.append(grid(top))
    out.append("\n".join('<circle cx="%.1f" cy="%.1f" r="2.2" fill="%s"/>'
                         % (*P(r["px"], r["py"], top), GRAY) for r in rows))
    out.append(callout(top, f"Parked 20 min: {len(stop_idx)} pings"))
    bx, by = P(0, -150, top)
    bx2, _ = P(1000, -150, top)
    out.append(f'<line class="bar" x1="{bx:.1f}" y1="{by:.1f}" x2="{bx2:.1f}" y2="{by:.1f}"/>'
               f'<text class="s" x="{bx2 + 5:.1f}" y="{by + 3:.1f}">1 km</text>')

    top += panel_h
    out.append(f'<text class="t" x="20" y="{top + 12}">SDT, 10 m bound: '
               f'{len(sdt)} rows, worst error {sdt_err:.0f} m</text>')
    out.append(grid(top))
    out.append(route(top))
    out.append(kept(sdt, PINK, top))
    out.append(callout(top, "Stop start and end kept"))

    top += panel_h
    out.append(f'<text class="t" x="20" y="{top + 12}">One point every {EVERY_M} m: '
               f'{len(dist)} rows, worst error {dist_err:.0f} m</text>')
    out.append(grid(top))
    out.append(route(top))
    out.append(kept(dist, CYAN, top))
    out.append(callout(top, "Stop start and end lost"))
    if dist_lost:
        ex, ey = P(rows[-1]["x"], rows[-1]["y"], top)
        out.append(f'<text class="s" x="{ex:.1f}" y="{ey + 16:.1f}" text-anchor="end">'
                   f'Last {dist_lost} pings not kept</text>')

    ly = H - 14
    out.append(f'<line class="ref" x1="20" y1="{ly - 4}" x2="44" y2="{ly - 4}"/>'
               f'<text class="l" x="50" y="{ly}">Actual route</text>'
               f'<circle cx="150" cy="{ly - 4}" r="2.2" fill="{GRAY}"/>'
               f'<text class="l" x="158" y="{ly}">Raw ping</text>'
               f'<circle cx="240" cy="{ly - 4}" r="3.2" fill="{PINK}"/>'
               f'<text class="l" x="248" y="{ly}">Kept by SDT</text>'
               f'<circle cx="350" cy="{ly - 4}" r="3.2" fill="{CYAN}"/>'
               f'<text class="l" x="358" y="{ly}">Kept every {EVERY_M} m</text>')
    out.append("</svg>")
    return "\n".join(out)


def rebuilt(rows, idx, t):
    for a, b in zip(idx, idx[1:]):
        ta, tb = rows[a]["t_min"], rows[b]["t_min"]
        if ta <= t <= tb:
            f = (t - ta) / (tb - ta) if tb > ta else 0
            return rows[a]["route_m"] + f * (rows[b]["route_m"] - rows[a]["route_m"])
    return None


def gen_stop(rows, sdt, dist):
    W, H = 600, 320
    L, R, T, B = 60, 585, 35, 260
    stop_idx = [r["i"] for r in rows if r["speed"] == 0 and r["i"] > 0]
    first, last = stop_idx[0], stop_idx[-1]
    stop_m = rows[first]["route_m"]
    t0, t1 = rows[first]["t_min"] - 2.5, rows[last]["t_min"] + 2.5
    dlo, dhi = -300, 300
    worst = max(abs(rebuilt(rows, dist, rows[i]["t_min"]) - stop_m) for i in stop_idx)

    def P(t, d):
        return (L + (t - t0) / (t1 - t0) * (R - L), B - (d - dlo) / (dhi - dlo) * (B - T))

    out = [hdr(W, H, "Position along the route around a 20 minute stop",
               "Distance from the parking spot over time. The actual position "
               "is flat while parked, and the track rebuilt from SDT rows "
               f"follows it. Rebuilt from one point every {EVERY_M} m, the "
               f"truck creeps through the stop, up to {worst:.0f} m from where "
               "it was parked.")]
    out.append(f'<text class="t" x="{L}" y="18">Where was the truck during the stop?</text>')

    x0, _ = P(rows[first]["t_min"], 0)
    x1, _ = P(rows[last]["t_min"], 0)
    out.append(f'<rect class="stop" x="{x0:.1f}" y="{T}" width="{x1 - x0:.1f}" height="{B - T}"/>')
    out.append(f'<text class="s" x="{(x0 + x1) / 2:.1f}" y="{T + 14}" text-anchor="middle">Parked 20 min</text>')
    for d in range(dlo, dhi + 1, 100):
        _, y = P(t0, d)
        out.append(f'<line class="grid" x1="{L}" y1="{y:.1f}" x2="{R}" y2="{y:.1f}"/>')
        label = "Parking spot" if d == 0 else f"{d:+d} m"
        out.append(f'<text class="s" x="{L - 6}" y="{y + 3:.1f}" text-anchor="end">{label}</text>')
    for t in range(int(t0 // 5 * 5 + 5), int(t1) + 1, 5):
        x, _ = P(t, 0)
        out.append(f'<text class="s" x="{x:.1f}" y="{B + 14}" text-anchor="middle">{t} min</text>')
    out.append(f'<line class="axis" x1="{L}" y1="{B}" x2="{R}" y2="{B}"/>')

    def series(idx, color):
        pts = " ".join("%.1f,%.1f" % P(rows[i]["t_min"], rows[i]["route_m"] - stop_m) for i in idx)
        dots = "\n".join('<circle cx="%.1f" cy="%.1f" r="3.0" fill="%s"/>'
                         % (*P(rows[i]["t_min"], rows[i]["route_m"] - stop_m), color) for i in idx)
        return (f'<polyline points="{pts}" fill="none" stroke="{color}" stroke-width="2.0" '
                f'stroke-linejoin="round"/>\n{dots}')

    out.append(f'<clipPath id="plot"><rect x="{L}" y="{T - 4}" width="{R - L}" height="{B - T + 8}"/></clipPath>')
    out.append('<g clip-path="url(#plot)">')
    out.append('<polyline class="ref" points="%s"/>' % " ".join(
        "%.1f,%.1f" % P(r["t_min"], r["route_m"] - stop_m) for r in rows))
    out.append(series(dist, CYAN))
    out.append(series(sdt, PINK))
    out.append("</g>")

    # Label the distance-sampling line where it is furthest from the spot.
    tw = max((rows[i]["t_min"] for i in stop_idx),
             key=lambda t: abs(rebuilt(rows, dist, t) - stop_m))
    dw = rebuilt(rows, dist, tw) - stop_m
    mx, my = P(tw, dw)
    my = my + 18 if dw < 0 else my - 10
    anchor = "start" if mx < (L + R) / 2 else "end"
    out.append(f'<text class="s" x="{mx:.1f}" y="{my:.1f}" text-anchor="{anchor}">'
               f'Every {EVERY_M} m: up to {worst:.0f} m off while parked</text>')
    sx, sy = P((rows[first]["t_min"] + rows[last]["t_min"]) / 2, 0)
    out.append(f'<text class="s" x="{sx:.1f}" y="{sy + 16:.1f}" text-anchor="middle">'
               'SDT: stays at the parking spot</text>')

    ly = H - 16
    out.append(f'<line class="ref" x1="{L}" y1="{ly - 4}" x2="{L + 24}" y2="{ly - 4}"/>'
               f'<text class="l" x="{L + 30}" y="{ly}">Actual</text>'
               f'<line x1="{L + 100}" y1="{ly - 4}" x2="{L + 124}" y2="{ly - 4}" stroke="{PINK}" stroke-width="2"/>'
               f'<text class="l" x="{L + 130}" y="{ly}">Rebuilt from SDT rows</text>'
               f'<line x1="{L + 280}" y1="{ly - 4}" x2="{L + 304}" y2="{ly - 4}" stroke="{CYAN}" stroke-width="2"/>'
               f'<text class="l" x="{L + 310}" y="{ly}">Rebuilt from every-{EVERY_M}-m rows</text>')
    out.append("</svg>")
    return "\n".join(out)


def main():
    data = refresh() if "--refresh" in sys.argv else json.load(open(DATA))
    rows, sdt = data["rows"], data["sdt"]
    dist = data["dist"][str(EVERY_M)]

    os.makedirs(OUT_DIR, exist_ok=True)
    for name, svg in (("gps-maps.svg", gen_maps(rows, sdt, dist)),
                      ("gps-stop.svg", gen_stop(rows, sdt, dist))):
        with open(os.path.join(OUT_DIR, name), "w") as f:
            f.write(svg + "\n")
        print("wrote", name)

    print(f"{len(rows)} pings")
    err, lost = worst_error(rows, sdt)
    print(f"SDT 10 m bound: {len(sdt)} rows, worst error {err:.0f} m, trailing lost {lost}")
    for m in SPACINGS:
        idx = data["dist"][str(m)]
        err, lost = worst_error(rows, idx)
        print(f"every {m} m: {len(idx)} rows, worst error {err:.0f} m, trailing lost {lost}")


if __name__ == "__main__":
    main()
