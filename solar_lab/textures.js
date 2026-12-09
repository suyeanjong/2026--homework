/*
 * textures.js — 행성 텍스쳐를 텍셀 배열로 계산하기
 * ------------------------------------------------------------
 * 실습에서 가져온 것
 *   Chap7 textureCubev4 : new Uint8Array(4 * 가로 * 세로)에 텍셀을 하나씩 채우는 이중 반복문
 *   Chap10 mandelbrot1  : CPU(JS)가 규칙으로 이미지를 계산해 텍스쳐로 올리는 방식
 *   Earth 과제 (elevationAt) : 위도·경도 격자 값 사이를 쌍선형 보간 (Chap2 mix와 같은 식)
 *
 * 배열의 배치는 구 맵(강의 09)과 같다.
 *   가로 j : 경도 −180° ~ 180°  →  s = 0 ~ 1
 *   세로 i : 위도  90° ~ −90°   →  i = 0 이 북극 (UNPACK_FLIP_Y_WEBGL 로 뒤집으면 t = 1 이 북극)
 */

var Tex = (function () {

    // ---------- 무작위 격자 + 쌍선형 보간 (Earth 과제의 고도 격자와 같은 구조) ----------
    // 격자 nlat × nlon, 경도 방향은 끝과 처음이 이어짐 (j1 = (j0 + 1) % nlon)
    // 북극·남극 줄은 한 값으로 맞춰 극에서 별 모양 무늬가 생기지 않게 함
    function makeGrid(nlat, nlon) {
        var g = new Float32Array(nlat * nlon);
        for (var i = 0; i < nlat; i++) {
            var pole = (i === 0 || i === nlat - 1) ? Math.random() : -1;
            for (var j = 0; j < nlon; j++) g[i * nlon + j] = pole >= 0 ? pole : Math.random();
        }
        return { g: g, nlat: nlat, nlon: nlon };
    }

    function lerp(a, b, t) { return (1 - t) * a + t * b; }

    // Earth 과제 elevationAt 그대로: 위도 lat(−90~90), 경도 lon(−180~180) [도]
    function gridAt(G, lat, lon) {
        var latStep = 180 / (G.nlat - 1), lonStep = 360 / G.nlon;
        var fi = (lat + 90) / latStep;
        var fj = (lon + 180) / lonStep;
        var i0 = Math.min(Math.floor(fi), G.nlat - 2);
        var j0 = Math.floor(fj) % G.nlon;
        var j1 = (j0 + 1) % G.nlon;
        var ti = fi - i0;
        var tj = fj - Math.floor(fj);
        // 격자 모서리가 보이지 않게 보간 비율을 부드럽게 (3t² − 2t³)
        ti = ti * ti * (3 - 2 * ti);
        tj = tj * tj * (3 - 2 * tj);
        var lower = lerp(G.g[i0 * G.nlon + j0], G.g[i0 * G.nlon + j1], tj);
        var upper = lerp(G.g[(i0 + 1) * G.nlon + j0], G.g[(i0 + 1) * G.nlon + j1], tj);
        return lerp(lower, upper, ti);
    }

    // 잡음 한 벌: 격자를 2배씩 촘촘하게 여러 장 겹침 (굵은 무늬 + 잔무늬)
    function makeNoise(baseLat, octaves) {
        var grids = [];
        for (var o = 0; o < octaves; o++) {
            var n = baseLat * Math.pow(2, o);
            grids.push(makeGrid(n + 1, n * 2));
        }
        return function (lat, lon) {
            var sum = 0, amp = 0.5, norm = 0;
            for (var o = 0; o < grids.length; o++) {
                sum += amp * gridAt(grids[o], lat, lon);
                norm += amp;
                amp *= 0.5;
            }
            return sum / norm;
        };
    }

    // 1차원 잡음 (고리의 반지름 방향, 코로나의 각도 방향)
    function makeNoise1(n, wrap) {
        var v = [];
        for (var i = 0; i <= n; i++) v.push(Math.random());
        if (wrap) v[n] = v[0];
        return function (x) {                // x: 0 ~ 1
            var f = x * n, i = Math.min(Math.floor(f), n - 1), t = f - i;
            t = t * t * (3 - 2 * t);
            return lerp(v[i], v[i + 1], t);
        };
    }

    function clamp01(x) { return x < 0 ? 0 : (x > 1 ? 1 : x); }
    function ramp(e0, e1, x) { var t = clamp01((x - e0) / (e1 - e0)); return t * t * (3 - 2 * t); }
    function mixColor(c1, c2, t) { t = clamp01(t); return [lerp(c1[0], c2[0], t), lerp(c1[1], c2[1], t), lerp(c1[2], c2[2], t)]; }

    function bandColor(palette, t) {         // 위도 줄무늬용 색 띠
        t = ((t % 1) + 1) % 1;
        var n = palette.length, f = t * n, i = Math.floor(f);
        return mixColor(palette[i % n], palette[(i + 1) % n], f - i);
    }

    // 지구 대륙은 낮·밤 텍스쳐가 같아야 하므로 잡음을 한 번만 만들어 둠
    var earthLand = null;
    function land() { if (!earthLand) earthLand = makeNoise(4, 5); return earthLand; }

    // ---------- 행성마다 (위도, 경도) → [r, g, b] 또는 [r, g, b, a] ----------
    function rocky(dark, light, crater) {
        var n = makeNoise(3, 5), c = makeNoise(16, 2);
        return function (lat, lon) {
            var cc = c(lat, lon);
            var t = n(lat, lon) * 1.2 - 0.1 - ramp(0.58, 0.72, cc) * crater;     // 잡음이 높은 곳을 어둡게 (크레이터·바다)
            return mixColor(dark, light, t);
        };
    }

    var painters = {
        sun: function () {
            var n = makeNoise(4, 5), g = makeNoise(24, 2);
            return function (lat, lon) {
                var t = clamp01(n(lat, lon) * 1.5 - 0.25 + g(lat, lon) * 0.3);
                return mixColor([1.0, 0.45, 0.05], [1.0, 0.92, 0.55], t);
            };
        },
        mercury: function () { return rocky([0.30, 0.28, 0.26], [0.72, 0.68, 0.63], 0.25); },
        venus: function () {
            var w = makeNoise(3, 4);
            return function (lat, lon) {
                var ww = w(lat, lon);
                var t = 0.5 + 0.5 * Math.sin(radians(lat) * 7 + ww * 6);
                return mixColor([0.80, 0.62, 0.35], [0.97, 0.88, 0.66], t * 0.7 + ww * 0.3);
            };
        },
        earth: function () {
            var L = land(), d = makeNoise(16, 3);
            return function (lat, lon) {
                var h = L(lat, lon), dt = d(lat, lon), alat = Math.abs(lat) / 90, col;
                if (h < 0.52) {
                    col = mixColor([0.02, 0.10, 0.35], [0.06, 0.32, 0.62], ramp(0.35, 0.52, h));
                } else {
                    col = mixColor([0.12, 0.42, 0.12], [0.62, 0.52, 0.30], ramp(0.3, 0.7, dt) * (1 - alat));
                    col = mixColor(col, [0.45, 0.40, 0.35], ramp(0.62, 0.72, h));
                }
                return mixColor(col, [0.95, 0.97, 1.0], ramp(0.80, 0.86, alat + dt * 0.06));   // 극지방 얼음
            };
        },
        // 지구 밤: 육지에 도시 불빛 점. 알파 = 육지(1)·바다(0) → 셰이더에서 바다만 정반사
        earth_night: function () {
            // 도시가 모인 지역(굵은 잡음) × 낱낱의 불빛(아주 촘촘한 잡음), 해안·평야에 많고 극지방엔 없음
            var L = land(), cluster = makeNoise(20, 3), dots = makeNoise(128, 1);
            return function (lat, lon) {
                var h = L(lat, lon), isLand = h >= 0.52 ? 1 : 0;
                var lowland = isLand * (1 - ramp(0.60, 0.70, h) * 0.8);
                var climate = 1 - ramp(50, 72, Math.abs(lat));
                var d = dots(lat, lon);
                var lights = ramp(0.5, 0.66, cluster(lat, lon)) * ramp(0.55, 0.85, d) * lowland * climate;
                lights += ramp(0.86, 0.95, d) * lowland * climate * 0.4;            // 흩어진 작은 마을
                lights = clamp01(lights * 1.6);
                return [1.0 * lights, 0.78 * lights, 0.45 * lights, isLand];
            };
        },
        earth_clouds: function () {
            var n = makeNoise(5, 5);
            return function (lat, lon) {
                var a = ramp(0.5, 0.72, n(lat, lon)) * 0.85;
                return [1, 1, 1, a];
            };
        },
        mars: function () {
            var n = makeNoise(3, 5), dk = makeNoise(5, 3);
            return function (lat, lon) {
                var col = mixColor([0.55, 0.22, 0.10], [0.85, 0.48, 0.28], n(lat, lon));
                col = mixColor(col, [0.30, 0.15, 0.10], ramp(0.55, 0.7, dk(lat, lon)) * 0.6);
                return mixColor(col, [0.95, 0.93, 0.90], ramp(0.88, 0.92, Math.abs(lat) / 90));
            };
        },
        jupiter: function () {
            var w = makeNoise(4, 5);
            var pal = [[0.85, 0.75, 0.60], [0.70, 0.52, 0.38], [0.92, 0.86, 0.75], [0.62, 0.45, 0.32], [0.88, 0.80, 0.68]];
            return function (lat, lon) {
                var col = bandColor(pal, lat / 180 * 4.5 + w(lat, lon) * 0.25);
                // 대적점: 남위 22°, 경도 40° 근처 타원
                var dx = (lon - 40) / 14, dy = (lat + 22) / 6;
                return mixColor(col, [0.75, 0.35, 0.22], 1 - ramp(0.6, 1.0, dx * dx + dy * dy));
            };
        },
        saturn: function () {
            var w = makeNoise(4, 4);
            var pal = [[0.90, 0.82, 0.62], [0.80, 0.70, 0.50], [0.94, 0.88, 0.70], [0.76, 0.66, 0.48]];
            return function (lat, lon) { return bandColor(pal, lat / 180 * 4 + w(lat, lon) * 0.12); };
        },
        uranus: function () {
            var w = makeNoise(3, 3);
            return function (lat, lon) { return mixColor([0.55, 0.80, 0.85], [0.70, 0.90, 0.92], 0.5 + 0.5 * Math.sin(radians(lat) * 6) * 0.3 + w(lat, lon) * 0.2); };
        },
        neptune: function () {
            var w = makeNoise(3, 4);
            return function (lat, lon) {
                var col = mixColor([0.15, 0.30, 0.75], [0.35, 0.55, 0.95], 0.5 + 0.4 * Math.sin(radians(lat) * 8 + w(lat, lon) * 4));
                var dx = (lon + 60) / 12, dy = (lat + 20) / 6;
                return mixColor(col, [0.08, 0.12, 0.35], 1 - ramp(0.5, 1.0, dx * dx + dy * dy));
            };
        },
        moon: function () { return rocky([0.35, 0.35, 0.35], [0.78, 0.78, 0.76], 0.3); }
    };

    // 행성 텍스쳐 텍셀 배열 (textureCubev4의 image1 과 같은 이중 반복문)
    function planet(key, width, height) {
        var paint = (painters[key] || painters.moon)();
        var image = new Uint8Array(4 * width * height);
        for (var i = 0; i < height; i++) {
            var lat = 90 - (i + 0.5) / height * 180;          // i = 0 이 북극
            for (var j = 0; j < width; j++) {
                var lon = (j + 0.5) / width * 360 - 180;
                var c = paint(lat, lon);
                var k = 4 * i * width + 4 * j;
                image[k]     = 255 * clamp01(c[0]);
                image[k + 1] = 255 * clamp01(c[1]);
                image[k + 2] = 255 * clamp01(c[2]);
                image[k + 3] = c.length > 3 ? 255 * clamp01(c[3]) : 255;
            }
        }
        return { data: image, width: width, height: height };
    }

    // 토성 고리: 가로 = 안쪽 → 바깥쪽 반지름. 알파로 빈틈(카시니 간극)을 표현
    // 양 끝 텍셀의 알파를 0으로 두어, CLAMP_TO_EDGE 로 범위 밖을 읽어도 투명하게 함 (그림자용)
    function ring(width, height) {
        var n = makeNoise1(48, false);
        var image = new Uint8Array(4 * width * height);
        for (var j = 0; j < width; j++) {
            var r = j / (width - 1);
            var v = n(r);
            var a = (0.35 + 0.6 * v) * ramp(0.0, 0.06, r) * (1 - ramp(0.94, 1.0, r));
            a *= 1 - (1 - ramp(0.0, 0.02, Math.abs(r - 0.62))) * 0.92;   // 카시니 간극
            if (r < 0.18) a *= 0.35;                                      // 안쪽의 옅은 C 고리
            if (j < 2 || j > width - 3) a = 0;
            var col = mixColor([0.62, 0.55, 0.45], [0.92, 0.86, 0.72], v);
            for (var i = 0; i < height; i++) {
                var k = 4 * i * width + 4 * j;
                image[k] = 255 * col[0]; image[k + 1] = 255 * col[1]; image[k + 2] = 255 * col[2];
                image[k + 3] = 255 * clamp01(a);
            }
        }
        return { data: image, width: width, height: height };
    }

    // 코로나(빛 번짐): 가운데에서 바깥으로 옅어지는 원 + 방사형 줄기
    function corona(size) {
        var rays = makeNoise1(64, true);
        var image = new Uint8Array(4 * size * size);
        for (var i = 0; i < size; i++) {
            for (var j = 0; j < size; j++) {
                var dx = (j + 0.5) / size * 2 - 1, dy = (i + 0.5) / size * 2 - 1;
                var d = Math.sqrt(dx * dx + dy * dy);
                var ang = (Math.atan2(dy, dx) + Math.PI) / (2 * Math.PI);
                var g = clamp01(1 - (d - 0.24) / 0.76);
                var glow = Math.pow(g, 2.6) * (0.55 + 0.9 * rays(ang)) + Math.pow(g, 8) * 0.6;
                glow *= 1 - ramp(0.85, 1.0, d);
                var col = mixColor([1.0, 0.55, 0.20], [1.0, 0.97, 0.88], Math.pow(g, 3));
                var k = 4 * i * size + 4 * j;
                image[k] = 255 * col[0]; image[k + 1] = 255 * col[1]; image[k + 2] = 255 * col[2];
                image[k + 3] = 255 * clamp01(glow);
            }
        }
        return { data: image, width: size, height: size };
    }

    return { planet: planet, ring: ring, corona: corona, makeNoise: makeNoise };
})();
