/*
 * solar.js — 강의 개념과 실습 코드만으로 다시 짠 태양계 시뮬레이터
 * ------------------------------------------------------------
 * 실습 코드에서 가져온 것 (폴더 이름은 교재 장 번호)
 *   Chap6 shadedSphere4 : tetrahedron / divideTriangle / triangle 로 구 만들기, init 순서, 버퍼 연결
 *   지구 과제 earth.js   : 위도·경도 변환(toLatLon), 자전축 기울기 × 자전 행렬
 *   Chap7 textureCubev4 : 텍셀 배열 텍스쳐(configureTexture), 텍스쳐 유닛 두 개(다중 텍스쳐)
 *   Chap9 figure         : 노드(createNode)와 행렬 스택(traverse)으로 태양 → 행성 → 위성 계층
 *   Chap7 pickCube5      : 프레임 버퍼 객체(FBO)에 물체마다 다른 색으로 그려 readPixels 로 고르기
 *   Chap3 rotatingSquare3·cad1 : 버튼·슬라이더·메뉴·키보드·마우스 이벤트, 윈도우 좌표 변환
 *   Chap5 perspective2  : 구면 좌표(radius, theta, phi)로 eye를 정해 lookAt
 * 강의 범위 밖(케플러 방정식, Canvas 2D 그리기, 가위 검사, 렌더 버퍼)은 쓰지 않는다.
 */
"use strict";

var canvas, gl;

// ---------- 셰이더 프로그램 (단편별 Phong) ----------
var cur = null;             // 프로그램 정보 { prog, a: {}, u: {} }

// ---------- 메시 ----------
var sphereMesh, orbitMesh, ringMesh, quadMesh;
var starMeshes = [];

// shadedSphere4 와 같은 전역 배열 (tetrahedron 이 여기에 채움)
var pointsArray = [], normalsArray = [], texCoordsArray = [];

var va = vec4(0.0, 0.0, -1.0, 1);
var vb = vec4(0.0, 0.942809, 0.333333, 1);
var vc = vec4(-0.816497, -0.471405, 0.333333, 1);
var vd = vec4(0.816497, -0.471405, 0.333333, 1);

// ---------- 텍스쳐 ----------
var textures = {};

// ---------- 물체 목록: 태양, 행성 8개, 달 ----------
var bodies = [];
var idx = {};

// ---------- 광원 (태양 위치의 점광원) ----------
var lightAmbient  = vec4(0.06, 0.06, 0.08, 1.0);
var lightDiffuse  = vec4(1.30, 1.27, 1.20, 1.0);
var lightSpecular = vec4(1.0, 1.0, 1.0, 1.0);
var attenuation   = [1.0, 0.012, 0.0004];   // 거리 감쇠 1/(a + b d + c d²)

// ---------- 상태 ----------
var state = {
    playing: true, speed: 1.0, simDays: 0.0, clock: 0.0,
    showOrbits: true, showCorona: true,
    showEarthFx: true, showMoons: true, showRing: true,
    showStars: true,
    moonView: false, selected: -1
};

// 카메라: 구면 좌표(theta, phi, radius) → eye, lookAt(eye, at, up)  (perspective2)
var DEFAULT_CAM = { theta: 30.0, phi: 28.0, radius: 88.0 };
var camera = {
    theta: DEFAULT_CAM.theta, phi: DEFAULT_CAM.phi, radius: DEFAULT_CAM.radius,
    at: [0, 0, 0], trans: 1.0, fromAt: [0, 0, 0], fromR: DEFAULT_CAM.radius, toR: DEFAULT_CAM.radius
};

var viewMatrix, projectionMatrix;
var modelViewMatrix;                    // figure.js 처럼 전역 모델-뷰 행렬 + 스택
var stack = [];
var lastTime = 0, lastStatus = 0;

window.onload = function () {
    setTimeout(init, 30);   // "텍스쳐 만드는 중…" 문구가 먼저 그려지도록
};

// =====================================================================
// init — shadedSphere4 순서: 컨텍스트 → 셰이더 → 정점 데이터 → 버퍼 → 텍스쳐 → 이벤트 → render
// =====================================================================
function init() {
    canvas = document.getElementById("gl-canvas");
    gl = WebGLUtils.setupWebGL(canvas, { alpha: false, antialias: true });
    if (!gl) { alert("WebGL isn't available"); return; }

    gl.clearColor(0.0, 0.0, 0.0, 1.0);
    gl.enable(gl.DEPTH_TEST);
    gl.enable(gl.BLEND);                                        // 강의 10 블렌딩
    gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);

    cur = makeProgramInfo(initShaders(gl, "vertex-phong", "fragment-phong"));

    // ---- 물체 목록 ----
    SUN.type = "sun";
    addBody(SUN);
    var i;
    for (i = 0; i < PLANETS.length; i++) {
        PLANETS[i].type = "planet";
        PLANETS[i].phase = (i * 47 + 20) % 360;
        addBody(PLANETS[i]);
    }
    for (i = 0; i < MOONS.length; i++) {
        MOONS[i].type = "moon";
        MOONS[i].phase = (i * 83 + 10) % 360;
        addBody(MOONS[i]);
    }
    for (i = 0; i < MOONS.length; i++) MOONS[i].parent = idx[MOONS[i].parentKey];

    // ---- 메시 → GPU 버퍼 ----
    tetrahedron(va, vb, vc, vd, 5);                          // 삼각형 4 × 4⁵ = 4096개
    sphereMesh = makeMesh(gl.TRIANGLES);
    createCircle(256);                         orbitMesh = makeMesh(gl.LINE_LOOP);
    createRing(PLANETS[5].ring.inner, PLANETS[5].ring.outer, 128); ringMesh = makeMesh(gl.TRIANGLE_STRIP);
    createQuad();                              quadMesh = makeMesh(gl.TRIANGLE_FAN);

    createStars(1400, 600); var s1 = makeMesh(gl.POINTS);
    createStars(350, 600);  var s2 = makeMesh(gl.POINTS);
    createStars(60, 600);   var s3 = makeMesh(gl.POINTS);
    starMeshes = [
        { mesh: s1, size: 1.0, color: vec4(0.75, 0.78, 0.85, 1.0) },
        { mesh: s2, size: 2.0, color: vec4(0.95, 0.95, 1.0, 1.0) },
        { mesh: s3, size: 3.0, color: vec4(1.0, 0.92, 0.80, 1.0) }
    ];

    // ---- 텍스쳐: 텍셀 배열을 계산해서 올림 ----
    for (i = 0; i < bodies.length; i++) {
        var b = bodies[i];
        var w = (b.key === "earth") ? 1024 : 512;
        textures[b.key] = configureTexture(Tex.planet(b.key, w, w / 2), gl.REPEAT);
    }
    textures.earth_night  = configureTexture(Tex.planet("earth_night", 1024, 512), gl.REPEAT);
    textures.earth_clouds = configureTexture(Tex.planet("earth_clouds", 1024, 512), gl.REPEAT);
    textures.ring   = configureTexture(Tex.ring(256, 4), gl.CLAMP_TO_EDGE);
    textures.corona = configureTexture(Tex.corona(256), gl.CLAMP_TO_EDGE);

    // 텍스쳐 유닛 1에는 지구 밤 텍스쳐를 계속 묶어 둠 (textureCubev4의 두 번째 텍스쳐)
    gl.activeTexture(gl.TEXTURE1);
    gl.bindTexture(gl.TEXTURE_2D, textures.earth_night);
    gl.activeTexture(gl.TEXTURE0);

    setupUI();
    updateInfo();

    requestAnimFrame(render);
}

function addBody(b) { idx[b.key] = bodies.length; bodies.push(b); }

function makeProgramInfo(prog) {
    var info = { prog: prog, a: {}, u: {} };
    info.a.vPosition = gl.getAttribLocation(prog, "vPosition");
    info.a.vNormal   = gl.getAttribLocation(prog, "vNormal");
    info.a.vTexCoord = gl.getAttribLocation(prog, "vTexCoord");
    gl.useProgram(prog);
    gl.uniform1i(gl.getUniformLocation(prog, "texture"), 0);        // 샘플러 ← 유닛 0
    gl.uniform1i(gl.getUniformLocation(prog, "nightTexture"), 1);   // 샘플러 ← 유닛 1
    return info;
}

// uniform 위치는 처음 쓸 때 찾아서 기억해 둠
function U(name) {
    if (!(name in cur.u)) cur.u[name] = gl.getUniformLocation(cur.prog, name);
    return cur.u[name];
}

// =====================================================================
// 모델링 — 구: shadedSphere4의 정사면체 재귀 분할
// =====================================================================
function tetrahedron(a, b, c, d, n) {
    divideTriangle(a, b, c, n);
    divideTriangle(d, c, b, n);
    divideTriangle(a, d, b, n);
    divideTriangle(a, c, d, n);
}

function divideTriangle(a, b, c, count) {
    if (count > 0) {
        var ab = normalize(mix(a, b, 0.5), true);
        var ac = normalize(mix(a, c, 0.5), true);
        var bc = normalize(mix(b, c, 0.5), true);
        divideTriangle(a, ab, ac, count - 1);
        divideTriangle(ab, b, bc, count - 1);
        divideTriangle(bc, c, ac, count - 1);
        divideTriangle(ab, bc, ac, count - 1);
    } else {
        triangle(a, b, c);
    }
}

// 구 맵 텍스쳐 좌표 (지구 과제 toLatLon 과 같은 식: x = cos(lat)sin(lon), y = sin(lat), z = cos(lat)cos(lon))
function getS(p) { return 0.5 + Math.atan2(p[0], p[2]) / (2 * Math.PI); }
function getT(p) { return 0.5 + Math.asin(Math.max(-1, Math.min(1, p[1]))) / Math.PI; }

// 단위 구라 위치가 곧 법선 (n = p, 방향이라 w = 0)
// 경도 ±180° 이음새에 걸친 삼각형은 작은 s에 1을 더해 텍스쳐를 거꾸로 훑지 않게 함 (REPEAT)
function triangle(a, b, c) {
    var v = [a, b, c];
    var s = [getS(a), getS(b), getS(c)];
    if (Math.max(s[0], s[1], s[2]) - Math.min(s[0], s[1], s[2]) > 0.5) {
        for (var k = 0; k < 3; k++) if (s[k] < 0.5) s[k] += 1.0;
    }
    for (k = 0; k < 3; k++) {
        pointsArray.push(v[k]);
        normalsArray.push(vec4(v[k][0], v[k][1], v[k][2], 0.0));
        texCoordsArray.push(vec2(s[k], getT(v[k])));
    }
}

// xz 평면 위 반지름 1 원 (궤도선) — 공전 방향과 같게 (cos, 0, −sin)
function createCircle(n) {
    for (var i = 0; i < n; i++) {
        var a = i / n * 2 * Math.PI;
        pushVertex(vec4(Math.cos(a), 0.0, -Math.sin(a), 1.0), vec2(0, 0));
    }
}

// 토성 고리: 안쪽 원과 바깥 원의 점을 번갈아 넣은 띠 (TRIANGLE_STRIP), 텍스쳐 s = 반지름 방향
function createRing(inner, outer, n) {
    for (var i = 0; i <= n; i++) {
        var a = i / n * 2 * Math.PI;
        pushVertex(vec4(inner * Math.cos(a), 0.0, -inner * Math.sin(a), 1.0), vec2(0, 0.5));
        pushVertex(vec4(outer * Math.cos(a), 0.0, -outer * Math.sin(a), 1.0), vec2(1, 0.5));
    }
}

// (−1,−1)~(1,1) 사각형 (코로나)
function createQuad() {
    pushVertex(vec4(-1, -1, 0, 1), vec2(0, 0));
    pushVertex(vec4(1, -1, 0, 1), vec2(1, 0));
    pushVertex(vec4(1, 1, 0, 1), vec2(1, 1));
    pushVertex(vec4(-1, 1, 0, 1), vec2(0, 1));
}

// 반지름 r 구면 위 무작위 점 (배경 별) — Chap2 gasket1처럼 Math.random으로 점을 뿌림
function createStars(count, r) {
    for (var i = 0; i < count; i++) {
        var u = Math.random() * 2 - 1, a = Math.random() * 2 * Math.PI;
        var s = Math.sqrt(1 - u * u);
        pushVertex(vec4(r * s * Math.cos(a), r * u, r * s * Math.sin(a), 1.0), vec2(0, 0));
    }
}

function pushVertex(p, t) {
    pointsArray.push(p);
    normalsArray.push(vec4(0, 1, 0, 0));
    texCoordsArray.push(t);
}

// 전역 배열 세 개를 각각 버퍼로 GPU에 보내고 비움 (shadedSphere4의 nBuffer·vBuffer + textureCube의 tBuffer)
function makeMesh(mode) {
    var m = { mode: mode, count: pointsArray.length };
    m.vBuffer = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, m.vBuffer);
    gl.bufferData(gl.ARRAY_BUFFER, flatten(pointsArray), gl.STATIC_DRAW);
    m.nBuffer = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, m.nBuffer);
    gl.bufferData(gl.ARRAY_BUFFER, flatten(normalsArray), gl.STATIC_DRAW);
    m.tBuffer = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, m.tBuffer);
    gl.bufferData(gl.ARRAY_BUFFER, flatten(texCoordsArray), gl.STATIC_DRAW);
    pointsArray = []; normalsArray = []; texCoordsArray = [];
    return m;
}

function bindAttrib(loc, buffer, size) {
    if (loc < 0) return;
    gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
    gl.vertexAttribPointer(loc, size, gl.FLOAT, false, 0, 0);
    gl.enableVertexAttribArray(loc);
}

function drawMesh(m) {
    bindAttrib(cur.a.vPosition, m.vBuffer, 4);
    bindAttrib(cur.a.vNormal, m.nBuffer, 4);
    bindAttrib(cur.a.vTexCoord, m.tBuffer, 2);
    gl.drawArrays(m.mode, 0, m.count);
}

// =====================================================================
// 텍스쳐 — textureCubev4 configureTexture (텍셀 배열 → 텍스쳐 객체)
// =====================================================================
function configureTexture(image, wrapS) {
    var texture = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, texture);
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, true);              // 배열 첫 줄(북극) → t = 1
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, image.width, image.height, 0,
                  gl.RGBA, gl.UNSIGNED_BYTE, image.data);
    gl.generateMipmap(gl.TEXTURE_2D);                           // 크기가 2의 거듭제곱이라 가능
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, wrapS);           // 경도 방향
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE); // 위도 방향
    return texture;
}

// =====================================================================
// 변환 — 인스턴스화 변환 M = T R S, 코드에 마지막으로 곱한 행렬이 정점에 먼저 적용
// =====================================================================
function orbitAngle(b) { return 360.0 * state.simDays / b.orbitPeriod + b.phase; }
function spinAngle(b) { return 360.0 * state.simDays / b.rotationPeriod * SPIN_SCALE; }

// 공전 틀: 궤도 반지름만큼 이동한 뒤 태양 둘레로 회전, 끝의 rotateY(−a)로 자전축 방향을 고정
function orbitFrame(b) {
    var a = orbitAngle(b);
    return mult(rotateY(a), mult(translate(b.orbitRadius, 0, 0), rotateY(-a)));
}

// 위성의 공전 변환 (행성 공전 틀 아래에 붙음)
function moonOrbit(m) {
    var a = 360.0 * state.simDays / m.displayPeriod + m.phase;
    return mult(rotateZ(m.inclination), mult(rotateY(a), translate(m.orbitRadius, 0, 0)));
}

// 물체 자기 몸의 변환 (공전 틀 안에서): 기울기 × 자전 × 크기
function bodyMatrix(b, scale) {
    var s = b.radius * scale;
    switch (b.type) {
    case "sun":    return mult(rotateZ(b.tilt), mult(rotateY(spinAngle(b) * 20.0), scalem(s, s, s)));
    case "moon":   return mult(rotateY(-90), scalem(s, s, s));      // 늘 같은 면이 행성을 향함
    default:       return mult(rotateZ(b.tilt), mult(rotateY(spinAngle(b)), scalem(s, s, s)));
    }
}

// 물체의 틀(공전까지만) — 노드의 transform 과 같은 값을 계층 순서대로 곱한 것
function frameMatrix(i) {
    var b = bodies[i];
    if (b.type === "planet") return orbitFrame(b);
    if (b.type === "moon") return mult(orbitFrame(bodies[b.parent]), moonOrbit(b));
    return mat4();
}

function worldPosition(i) {
    var p = mult(frameMatrix(i), vec4(0, 0, 0, 1));
    return vec3(p[0], p[1], p[2]);
}

function isVisible(i) {
    var t = bodies[i].type;
    if (t === "moon") return state.showMoons;
    return true;
}

// =====================================================================
// 계층 모델 — Chap9 figure.js 의 createNode / traverse 그대로
//   태양 → 행성(형제로 이어짐) → 위성(행성의 자식, 같은 행성 위성끼리 형제)
// =====================================================================
var figure = [];

function createNode(transform, render, sibling, child) {
    return { transform: transform, render: render, sibling: sibling, child: child };
}

function initNodes() {
    var i, n = bodies.length;
    for (i = 0; i < n; i++) figure[i] = createNode(mat4(), null, null, null);

    figure[0] = createNode(mat4(), drawBody, 1, null);                    // 태양
    for (i = 1; i <= PLANETS.length; i++) {
        var next = i < PLANETS.length ? i + 1 : null;
        figure[i] = createNode(orbitFrame(bodies[i]), drawBody, next, null);
    }
    var lastMoon = {};
    for (i = 0; i < MOONS.length; i++) {
        var id = idx[MOONS[i].key], p = MOONS[i].parent;
        figure[id] = createNode(moonOrbit(MOONS[i]), drawBody, null, null);
        if (lastMoon[p] === undefined) figure[p].child = id;              // 첫 위성 = 자식
        else figure[lastMoon[p]].sibling = id;                            // 다음 위성 = 형제
        lastMoon[p] = id;
    }
}

function traverse(Id) {
    if (Id == null) return;
    stack.push(modelViewMatrix);
    modelViewMatrix = mult(modelViewMatrix, figure[Id].transform);
    figure[Id].render(Id);
    if (figure[Id].child != null) traverse(figure[Id].child);
    modelViewMatrix = stack.pop();
    if (figure[Id].sibling != null) traverse(figure[Id].sibling);
}

// 노드의 그리기 함수: 틀(modelViewMatrix) 안에서 자기 몸 변환만 잠깐 곱해 그리고 되돌림
function drawBody(i) {
    var b = bodies[i];
    if (!isVisible(i)) return;

    if (b.type === "sun") {
        setMode(1);
        gl.uniform3fv(U("emission"), flatten(SUN.emission));
    } else {
        setMode(0);
        setMaterial(b.specular, b.shininess);
    }
    var earthFx = (b.key === "earth" && state.showEarthFx);
    gl.uniform1f(U("useNight"), earthFx ? 1.0 : 0.0);
    bindTex(b.key);

    stack.push(modelViewMatrix);
    modelViewMatrix = mult(modelViewMatrix, bodyMatrix(b, 1.0));
    setMatrices(modelViewMatrix, projectionMatrix);
    drawMesh(sphereMesh);
    modelViewMatrix = stack.pop();
    gl.uniform1f(U("useNight"), 0.0);
}

// =====================================================================
// 그리기 도우미
// =====================================================================
function setMatrices(mv, proj, skipNormal) {
    gl.uniformMatrix4fv(U("modelViewMatrix"), false, flatten(mv));
    gl.uniformMatrix4fv(U("projectionMatrix"), false, flatten(proj));
    // 법선 행렬: 모델-뷰 왼쪽 위 3×3의 역행렬의 전치 
    gl.uniformMatrix3fv(U("normalMatrix"), false, flatten(skipNormal ? mat3() : normalMatrix(mv, true)));
}

// 물질 속성 × 광원 속성 = ○○Product (shadedSphere4)
function setMaterial(specular, shininess) {
    var materialAmbient = vec4(1.0, 1.0, 1.0, 1.0);
    var materialDiffuse = vec4(1.0, 1.0, 1.0, 1.0);
    var materialSpecular = vec4(specular, specular, specular, 1.0);
    gl.uniform4fv(U("ambientProduct"), flatten(mult(lightAmbient, materialAmbient)));
    gl.uniform4fv(U("diffuseProduct"), flatten(mult(lightDiffuse, materialDiffuse)));
    gl.uniform4fv(U("specularProduct"), flatten(mult(lightSpecular, materialSpecular)));
    gl.uniform1f(U("shininess"), shininess);
}

function setMode(mode) { gl.uniform1f(U("mode"), mode); }   // 0 조명, 1 방사, 2 단색
function setColor(c) { gl.uniform4fv(U("color"), flatten(c)); }
function bindTex(key) { gl.bindTexture(gl.TEXTURE_2D, textures[key]); }

function additiveBlend(on) {   // 빛 번짐은 더하기 혼합 (겹칠수록 밝아짐)
    if (on) gl.blendFunc(gl.SRC_ALPHA, gl.ONE);
    else gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
}

var SELECT_COLOR = vec4(1.0, 0.77, 0.32, 0.95);

// =====================================================================
// 장면 그리기
// 불투명(별·태양·행성·달) → 선 → 반투명(구름·고리) → 더하기 혼합(코로나)
// =====================================================================
function drawScene(view, proj) {
    projectionMatrix = proj;
    var i;

    gl.uniform4fv(U("lightPosition"), flatten(mult(view, vec4(0, 0, 0, 1))));   // 태양 = 점광원
    gl.uniform3fv(U("attenuation"), flatten(attenuation));
    gl.uniform1f(U("twoSided"), 0.0);
    gl.uniform1f(U("pointSize"), 1.0);
    gl.uniform1f(U("useNight"), 0.0);

    // 1) 배경 별 (gl.POINTS) — 깊이 버퍼에 쓰지 않아 항상 뒤에 있음
    if (state.showStars) {
        setMode(2);
        gl.depthMask(false);
        setMatrices(view, proj, true);
        for (var s = 0; s < starMeshes.length; s++) {
            gl.uniform1f(U("pointSize"), starMeshes[s].size);
            setColor(starMeshes[s].color);
            drawMesh(starMeshes[s].mesh);
        }
        gl.depthMask(true);
        gl.uniform1f(U("pointSize"), 1.0);
    }

    // 2) 태양·행성·달 — 계층 모델을 행렬 스택으로 순회
    initNodes();
    modelViewMatrix = view;
    traverse(0);

    // 3) 궤도선 (gl.LINE_LOOP)
    setMode(2);
    if (state.showOrbits) {
        for (i = 1; i <= PLANETS.length; i++) {
            var r = bodies[i].orbitRadius;
            setColor(state.selected === i ? SELECT_COLOR : vec4(0.55, 0.62, 0.80, 0.30));
            setMatrices(mult(view, scalem(r, r, r)), proj, true);
            drawMesh(orbitMesh);
        }
        if (state.showMoons) {
            for (i = 0; i < MOONS.length; i++) {
                var mo = MOONS[i], d = mo.orbitRadius;
                setColor(state.selected === idx[mo.key] ? SELECT_COLOR : vec4(0.55, 0.62, 0.80, 0.22));
                setMatrices(mult(view, mult(orbitFrame(bodies[mo.parent]), mult(rotateZ(mo.inclination), scalem(d, d, d)))), proj, true);
                drawMesh(orbitMesh);
            }
        }
    }

    // 4) 지구 구름층 — 지구보다 조금 큰 구, 지표와 다른 속도로 돎. 반투명이라 깊이 쓰기 막음
    if (state.showEarthFx) {
        var earth = PLANETS[2], rc = earth.radius * 1.02;
        setMode(0);
        setMaterial(0.0, 1.0);
        bindTex("earth_clouds");
        gl.depthMask(false);
        setMatrices(mult(view, mult(orbitFrame(earth), mult(rotateZ(earth.tilt),
            mult(rotateY(spinAngle(earth) * 1.12 + 40), scalem(rc, rc, rc))))), proj);
        drawMesh(sphereMesh);
        gl.depthMask(true);
    }

    // 5) 토성 고리 — 반투명: 마지막에, 깊이 쓰기를 막고(depthMask(false)), 양면 조명
    if (state.showRing) {
        var saturn = PLANETS[5], rs = saturn.radius;
        setMode(0);
        setMaterial(0.05, 5.0);
        gl.uniform1f(U("twoSided"), 1.0);
        bindTex("ring");
        setMatrices(mult(view, mult(orbitFrame(saturn), mult(rotateZ(saturn.tilt), scalem(rs, rs, rs)))), proj);
        gl.depthMask(false);
        drawMesh(ringMesh);
        gl.depthMask(true);
        gl.uniform1f(U("twoSided"), 0.0);
    }

    if (state.showCorona) drawCorona(view, proj);         // 6) 태양 코로나
}

// 눈 좌표계 위치 p에 카메라를 정면으로 보는 사각형 (회전 없이 이동·크기만)
function billboard(p, size, angle) {
    return mult(translate(p[0], p[1], p[2]), mult(rotateZ(angle || 0), scalem(size, size, size)));
}

// 태양 코로나: 카메라를 향하는 사각형 2장에 빛 번짐 텍스쳐, 더하기 혼합
function drawCorona(view, proj) {
    var se = mult(view, vec4(0, 0, 0, 1));
    var R = SUN.radius;
    var pulse = 1.0 + 0.025 * Math.sin(state.clock * 1.7);
    setMode(1);
    bindTex("corona");
    additiveBlend(true);
    gl.depthMask(false);
    var layers = [
        { size: R * 3.5 * pulse, angle: state.clock * 2.0,  em: [0.50, 0.425, 0.31] },
        { size: R * 6.0,         angle: -state.clock * 1.3, em: [0.275, 0.16, 0.06] }
    ];
    for (var k = 0; k < layers.length; k++) {
        gl.uniform3fv(U("emission"), flatten(layers[k].em));
        setMatrices(billboard(se, layers[k].size, layers[k].angle), proj, true);
        drawMesh(quadMesh);
    }
    gl.depthMask(true);
    additiveBlend(false);
}

// =====================================================================
// 관측: 구면 좌표 카메라 + 선택 물체 추적 + 지구에서 달 보기
// =====================================================================
function cameraTarget() {
    return state.selected >= 0 ? worldPosition(state.selected) : vec3(0, 0, 0);
}

function startCameraMove(newRadius) {
    camera.trans = 0.0;
    camera.fromAt = camera.at.slice();
    camera.fromR = camera.radius;
    camera.toR = newRadius;
}

function updateCamera(dt) {
    var target = cameraTarget();
    if (camera.trans < 1.0) {
        camera.trans = Math.min(1.0, camera.trans + dt * 1.6);
        var k = camera.trans * camera.trans * (3 - 2 * camera.trans);
        camera.at = mix(camera.fromAt, target, k);
        camera.radius = camera.fromR + (camera.toR - camera.fromR) * k;
    } else {
        camera.at = target;
    }
}

// perspective2: eye = at + radius · (cos φ sin θ, sin φ, cos φ cos θ)
function eyePosition() {
    var t = radians(camera.theta), p = radians(camera.phi), r = camera.radius;
    return vec3(camera.at[0] + r * Math.cos(p) * Math.sin(t),
                camera.at[1] + r * Math.sin(p),
                camera.at[2] + r * Math.cos(p) * Math.cos(t));
}

function minRadius() { return state.selected >= 0 ? bodies[state.selected].radius * 2.2 : 5.0; }

// 지구 표면(달 쪽)에 카메라를 두고 달을 바라봄
function moonViewMatrix() {
    var e = worldPosition(idx.earth), m = worldPosition(idx.moon);
    var dir = normalize(subtract(m, e));
    var h = PLANETS[2].radius * 1.06;
    return lookAt(vec3(e[0] + dir[0] * h, e[1] + dir[1] * h, e[2] + dir[2] * h), m, vec3(0, 1, 0));
}

// 달의 위상: 달에서 본 태양 방향과 지구 방향이 이루는 각으로 밝은 부분 비율을 구함
function moonPhase() {
    var e = worldPosition(idx.earth), m = worldPosition(idx.moon);
    var toSun = normalize(negate(m)), toEarth = normalize(subtract(e, m));
    var lit = (1 + dot(toSun, toEarth)) / 2;
    var c = cross(negate(e), subtract(m, e));
    var waxing = c[1] > 0;
    var name;
    if (lit < 0.03) name = "삭 (신월)";
    else if (lit > 0.97) name = "보름달";
    else if (waxing) name = lit < 0.4 ? "초승달" : (lit < 0.6 ? "상현달" : "차오르는 달");
    else name = lit < 0.4 ? "그믐달" : (lit < 0.6 ? "하현달" : "기우는 달");
    return { lit: lit, name: name, waxing: waxing };
}

// =====================================================================
// render — requestAnimFrame 으로 자기 자신을 예약 (webgl-utils)
// =====================================================================
function render(now) {
    var dt = lastTime ? (now - lastTime) / 1000.0 : 0.0;
    lastTime = now;
    if (dt > 0.1) dt = 0.1;

    state.clock += dt;
    if (state.playing) state.simDays += dt * DAYS_PER_SECOND * state.speed;

    updateCamera(dt);

    gl.activeTexture(gl.TEXTURE0);

    gl.viewport(0, 0, canvas.width, canvas.height);
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);

    var aspect = canvas.width / canvas.height;
    if (state.moonView) {
        viewMatrix = moonViewMatrix();
        projectionMatrix = perspective(55.0, aspect, 0.05, 1500.0);
    } else {
        viewMatrix = lookAt(eyePosition(), camera.at, vec3(0, 1, 0));
        projectionMatrix = perspective(45.0, aspect, 0.3, 1500.0);
    }
    var mainProj = projectionMatrix;
    drawScene(viewMatrix, mainProj);
    projectionMatrix = mainProj;

    if (now - lastStatus > 150) {
        updateStatus();
        if (state.moonView) updateInfo();
        lastStatus = now;
    }
    requestAnimFrame(render);
}

// =====================================================================
// 고르기 — Chap7 pickCube5: 프레임 버퍼 객체에 물체마다 고유한 색으로 그리고 readPixels
//   렌더 버퍼(깊이)는 강의에 없어서, 먼 것부터 그리는 화가 알고리즘으로 가려짐을 처리
// =====================================================================
var framebuffer = null, pickTexture = null, pickW = 0, pickH = 0;

function initPicking(w, h) {
    pickTexture = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, pickTexture);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, w, h, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);     // 캔버스 크기라 mipmap 없음
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);

    framebuffer = gl.createFramebuffer();
    gl.bindFramebuffer(gl.FRAMEBUFFER, framebuffer);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, pickTexture, 0);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    pickW = w; pickH = h;
}

function pick(x, y) {          // x, y: 캔버스 픽셀 (왼쪽 아래 원점)
    if (pickW !== canvas.width || pickH !== canvas.height) initPicking(canvas.width, canvas.height);

    // 화면 밖 그림판에 그리기
    gl.bindFramebuffer(gl.FRAMEBUFFER, framebuffer);
    gl.viewport(0, 0, canvas.width, canvas.height);
    gl.clearColor(0.0, 0.0, 0.0, 1.0);
    gl.clear(gl.COLOR_BUFFER_BIT);
    gl.disable(gl.DEPTH_TEST);
    gl.disable(gl.BLEND);
    setMode(2);

    // 눈에서 먼 것부터 (화가 알고리즘)
    var list = [];
    for (var i = 0; i < bodies.length; i++) {
        if (!isVisible(i)) continue;
        var pe = mult(viewMatrix, mult(frameMatrix(i), vec4(0, 0, 0, 1)));
        if (pe[2] > -0.1) continue;                                  // 카메라 뒤
        list.push({ i: i, z: pe[2] });
    }
    list.sort(function (a, b) { return a.z - b.z; });

    // 작은 위성도 화면에서 10픽셀은 잡히게 고르기용 구를 키움
    var pxPerUnitAt1 = canvas.height / (2 * Math.tan(radians(state.moonView ? 27.5 : 22.5)));
    for (var k = 0; k < list.length; k++) {
        var b = bodies[list[k].i];
        var minR = 10 * (-list[k].z) / pxPerUnitAt1;
        var s = Math.max(b.radius, minR) / b.radius;
        setColor(vec4((list[k].i + 1) / 255, 0.0, 0.0, 1.0));       // 물체 번호 = 빨강 값
        setMatrices(mult(viewMatrix, mult(frameMatrix(list[k].i), bodyMatrix(b, s))), projectionMatrix, true);
        drawMesh(sphereMesh);
    }

    var color = new Uint8Array(4);
    gl.readPixels(x, y, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, color);

    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.enable(gl.DEPTH_TEST);
    gl.enable(gl.BLEND);
    return color[0] - 1;        // 0(배경)이면 −1
}

function selectBody(i) {
    if (i < 0 || i >= bodies.length || !isVisible(i)) return;
    state.moonView = false;
    state.selected = i;
    var b = bodies[i], r;
    if (b.type === "sun") r = 22.0;
    else if (b.type === "moon") r = Math.max(b.radius * 10.0, 2.5);
    else if (b.key === "saturn") r = b.radius * 9.0;
    else if (b.key === "jupiter") r = b.radius * 5.5;
    else r = Math.max(b.radius * 7.0, 4.0);
    startCameraMove(r);
    document.getElementById("planetMenu").value = String(i);
    refreshButtons();
    updateInfo();
}

function resetView() {
    state.moonView = false;
    state.selected = -1;
    camera.theta = DEFAULT_CAM.theta;
    camera.phi = DEFAULT_CAM.phi;
    startCameraMove(DEFAULT_CAM.radius);
    document.getElementById("planetMenu").value = "-1";
    refreshButtons();
    updateInfo();
}

function toggleMoonView() {
    if (state.moonView) { state.moonView = false; selectBody(idx.moon); return; }
    state.showMoons = true;
    state.moonView = true;
    refreshButtons();
    updateInfo();
}

// =====================================================================
// 입력과 상호 작용 — Chap3 rotatingSquare3(버튼·슬라이더·메뉴·키), cad1(마우스 좌표)
// =====================================================================
function setupUI() {
    var menu = document.getElementById("planetMenu");
    for (var i = 0; i < bodies.length; i++) {
        var b = bodies[i];
        var opt = document.createElement("option");
        opt.value = String(i);
        var label = b.name;
        if (b.type === "planet") label = i + ". " + b.name;
        else if (b.type === "sun") label = "0. " + b.name;
        else if (b.type === "moon") label = "　└ " + b.name + " (" + bodies[b.parent].name + ")";
        opt.textContent = label;
        menu.appendChild(opt);
    }

    function toggle(id, key) {            // 체크 상자 하나 = 상태 하나
        document.getElementById(id).onchange = function () {
            state[key] = this.checked;
            refreshButtons();
            this.blur();              // Space 키가 체크 상자를 다시 누르지 않게
        };
    }
    document.getElementById("btnPlay").onclick = function () { togglePlay(); this.blur(); };
    toggle("chkOrbit", "showOrbits");
    toggle("chkCorona", "showCorona");
    toggle("chkEarthFx", "showEarthFx");
    toggle("chkMoons", "showMoons");
    toggle("chkRing", "showRing");
    toggle("chkStars", "showStars");
    document.getElementById("btnReset").onclick = function () { resetView(); this.blur(); };
    document.getElementById("btnMoonView").onclick = function () { toggleMoonView(); this.blur(); };

    document.getElementById("speedSlider").oninput = function (event) { setSpeed(parseFloat(event.target.value)); };

    menu.onchange = function () {
        var v = parseInt(menu.value, 10);
        if (v < 0) resetView(); else selectBody(v);
        menu.blur();
    };

    // 마우스: 드래그 = 카메라 회전, 짧은 클릭 = 고르기
    var dragging = false, lastX = 0, lastY = 0, moved = 0;
    canvas.addEventListener("mousedown", function (event) {
        dragging = true; moved = 0;
        lastX = event.clientX; lastY = event.clientY;
    });
    window.addEventListener("mousemove", function (event) {
        if (!dragging) return;
        var dx = event.clientX - lastX, dy = event.clientY - lastY;
        lastX = event.clientX; lastY = event.clientY;
        moved += Math.abs(dx) + Math.abs(dy);
        if (state.moonView) return;
        camera.theta -= dx * 0.35;
        camera.phi = Math.max(-89, Math.min(89, camera.phi + dy * 0.35));
    });
    window.addEventListener("mouseup", function (event) {
        if (!dragging) return;
        dragging = false;
        if (moved < 5 && event.target === canvas && !state.moonView) handleClick(event);
    });

    // 휠: 카메라 거리
    canvas.addEventListener("wheel", function (event) {
        event.preventDefault();
        if (state.moonView) return;
        var f = Math.exp(event.deltaY * 0.0012), minR = minRadius();
        camera.radius = Math.max(minR, Math.min(250, camera.radius * f));
        camera.fromR = Math.max(minR, camera.fromR * f);
        camera.toR = Math.max(minR, Math.min(250, camera.toR * f));
    }, { passive: false });

    // 키보드 (rotatingSquare3의 window.onkeydown)
    window.onkeydown = function (event) {
        if (event.target && event.target.tagName === "SELECT") return;
        var key = event.key;
        if (key === " ") { event.preventDefault(); togglePlay(); }
        else if (key === "+" || key === "=") stepSpeed(1.25);
        else if (key === "-" || key === "_") stepSpeed(1 / 1.25);
        else if (key >= "0" && key <= "8") selectBody(parseInt(key, 10));
        else if (key === "v" || key === "V") toggleMoonView();
        else if (key === "r" || key === "R") resetView();
        else if (key === "o" || key === "O") { state.showOrbits = !state.showOrbits; refreshButtons(); }
    };

    refreshButtons();
}

// 클릭 위치(윈도우 좌표, 왼쪽 위 원점) → 캔버스 픽셀(왼쪽 아래 원점) — cad1과 같은 y 뒤집기
function handleClick(event) {
    var rect = canvas.getBoundingClientRect();
    var mx = event.clientX - rect.left, my = event.clientY - rect.top;
    var pr = canvas.width / rect.width;
    var i = pick(Math.floor(mx * pr), Math.floor((rect.height - my) * pr));
    if (i >= 0) selectBody(i);
}

function togglePlay() { state.playing = !state.playing; refreshButtons(); }

function stepSpeed(factor) {
    var v = Math.round(state.speed * factor * 10) / 10;
    if (v === state.speed) v = state.speed + (factor > 1 ? 0.1 : -0.1);
    setSpeed(v);
}

function setSpeed(v) {
    state.speed = Math.max(0.1, Math.min(10.0, Math.round(v * 10) / 10));
    document.getElementById("speedSlider").value = state.speed;
    document.getElementById("speedValue").textContent = state.speed.toFixed(1) + "×";
}

function refreshButtons() {
    if (state.selected >= 0 && !isVisible(state.selected)) { state.selected = -1; startCameraMove(DEFAULT_CAM.radius); updateInfo(); }
    if (!state.showMoons && state.moonView) { state.moonView = false; updateInfo(); }

    document.getElementById("btnPlay").textContent = state.playing ? "일시정지" : "재생";
    document.getElementById("btnMoonView").textContent = state.moonView ? "달 보기 끝내기" : "지구에서 달 보기";
    var checks = {
        chkOrbit: "showOrbits", chkCorona: "showCorona",
        chkEarthFx: "showEarthFx", chkMoons: "showMoons", chkRing: "showRing",
        chkStars: "showStars"
    };
    for (var id in checks) document.getElementById(id).checked = state[checks[id]];
}

function updateInfo() {
    var el = document.getElementById("info");
    if (state.moonView) {
        var ph = moonPhase();
        el.innerHTML = "<b>지구에서 본 달</b><br>위상: " + ph.name +
            "<br>밝은 부분: " + Math.round(ph.lit * 100) + "%" +
            "<br>V 키로 끝내기";
        return;
    }
    if (state.selected < 0) {
        el.innerHTML = "<b>태양계</b><br>행성을 클릭하거나 1~8 키, 지구에서 달 보기는 V 키";
        return;
    }
    var b = bodies[state.selected];
    var text = "<b>" + b.name + "</b>";
    for (var k in b.info) text += "<br>" + k + ": " + b.info[k];
    el.innerHTML = text + "<br>R 키 또는 시점 초기화로 해제";
}

function updateStatus() {
    document.getElementById("status").textContent =
        "경과 " + Math.floor(state.simDays) + "일 (" + (state.simDays / 365.25).toFixed(2) + "년) · 배속 " +
        state.speed.toFixed(1) + "× · " + (state.playing ? "재생 중" : "일시정지");
}
