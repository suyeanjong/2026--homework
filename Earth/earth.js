"use strict";

var canvas, gl, program;

var numTimesToSubdivide = 5;

var va = vec4( 0.0,       0.0,      -1.0,      1);
var vb = vec4( 0.0,       0.942809,  0.333333, 1);
var vc = vec4(-0.816497, -0.471405,  0.333333, 1);
var vd = vec4( 0.816497, -0.471405,  0.333333, 1);

var pointsArray  = [];
var normalsArray = [];
var colorsArray  = [];

// 고도 격자: 6° 간격, 31 × 60 = 1860개 점
var LAT_STEP = 6, LON_STEP = 6;
var NLAT = 180 / LAT_STEP + 1;
var NLON = 360 / LON_STEP;
var elevGrid = new Float32Array(NLAT * NLON);

var exaggeration = 40;      // 고도 과장 배율
var spin = -127.0;          // 자전 각도 (-127이면 한반도가 정면)
var spinSpeed = 0.2;        // 자전 속도
var sunAngle = 30.0;        // 태양 방향 각도
var TILT = 23.5;            // 자전축 기울기

var modelViewMatrixLoc, projectionMatrixLoc, normalMatrixLoc, lightPositionLoc;
var vBuffer, nBuffer, cBuffer;

// ---------------------------------------------------------------------
// 1. 구 만들기 (shadedSphere4 그대로)
// ---------------------------------------------------------------------
function tetrahedron(a, b, c, d, n) {
    divideTriangle(a, b, c, n);
    divideTriangle(d, c, b, n);
    divideTriangle(a, d, b, n);
    divideTriangle(a, c, d, n);
}

function divideTriangle(a, b, c, count) {
    if ( count > 0 ) {
        var ab = mix( a, b, 0.5);
        var ac = mix( a, c, 0.5);
        var bc = mix( b, c, 0.5);

        ab = normalize(ab, true);
        ac = normalize(ac, true);
        bc = normalize(bc, true);

        divideTriangle( a, ab, ac, count - 1 );
        divideTriangle( ab, b, bc, count - 1 );
        divideTriangle( bc, c, ac, count - 1 );
        divideTriangle( ab, bc, ac, count - 1 );
    }
    else {
        triangle( a, b, c );
    }
}

// ---------------------------------------------------------------------
// 2. 구 위의 점 → 위도, 경도
//    x = cos(lat)sin(lon), y = sin(lat), z = cos(lat)cos(lon)
// ---------------------------------------------------------------------
function toLatLon(p) {
    var lat = Math.asin( p[1] ) * 180 / Math.PI;
    var lon = Math.atan2( p[0], p[2] ) * 180 / Math.PI;
    return [lat, lon];
}

// ---------------------------------------------------------------------
// 3. 격자 사이 고도 = 쌍선형 보간 (Chap2 mix와 같은 식)
// ---------------------------------------------------------------------
function lerp(a, b, t) { return (1 - t) * a + t * b; }
function elev(i, j) { return elevGrid[i * NLON + j]; }

function elevationAt(lat, lon) {
    var fi = (lat + 90) / LAT_STEP;
    var fj = (lon + 180) / LON_STEP;
    var i0 = Math.min(Math.floor(fi), NLAT - 2);
    var j0 = Math.floor(fj) % NLON;
    var j1 = (j0 + 1) % NLON;
    var ti = fi - i0;
    var tj = fj - Math.floor(fj);
    var lower = lerp( elev(i0,     j0), elev(i0,     j1), tj );
    var upper = lerp( elev(i0 + 1, j0), elev(i0 + 1, j1), tj );
    return lerp( lower, upper, ti );
}

// ---------------------------------------------------------------------
// 4. 고도 → 색
// ---------------------------------------------------------------------
function colorOf(h) {
    if ( h <= 0 )        return vec4(0.10, 0.30, 0.70, 1.0);   // 바다
    else if ( h < 500 )  return vec4(0.20, 0.55, 0.25, 1.0);   // 저지대
    else if ( h < 2000 ) return vec4(0.65, 0.60, 0.35, 1.0);   // 고원
    else                 return vec4(0.50, 0.35, 0.20, 1.0);   // 산
}

// ---------------------------------------------------------------------
// 5. 삼각형 하나 넣기 (shadedSphere4의 triangle + 고도)
// ---------------------------------------------------------------------
var EARTH_R = 6371000.0;

function triangle(a, b, c) {
    var verts = [a, b, c];
    var p = [];

    for ( var k = 0; k < 3; k++ ) {
        var ll = toLatLon(verts[k]);
        var h = elevationAt(ll[0], ll[1]);
        var r = 1.0 + exaggeration * Math.max(h, 0) / EARTH_R;
        p[k] = vec4( r * verts[k][0], r * verts[k][1], r * verts[k][2], 1.0 );
        colorsArray.push( colorOf(h) );
    }

    // 면 법선 (shadedSphere4와 같은 방법)
    var t1 = subtract(p[1], p[0]);
    var t2 = subtract(p[2], p[0]);
    var normal = normalize( cross(t2, t1) );
    normal = vec4(normal);
    normal[3] = 0.0;

    normalsArray.push(normal);
    normalsArray.push(normal);
    normalsArray.push(normal);

    pointsArray.push(p[0]);
    pointsArray.push(p[1]);
    pointsArray.push(p[2]);
}

// ---------------------------------------------------------------------
// 6. 다시 만들기 (Chap2 과제 rebuild)
// ---------------------------------------------------------------------
function rebuild() {
    pointsArray = [];
    normalsArray = [];
    colorsArray = [];
    tetrahedron(va, vb, vc, vd, numTimesToSubdivide);

    gl.bindBuffer( gl.ARRAY_BUFFER, nBuffer );
    gl.bufferData( gl.ARRAY_BUFFER, flatten(normalsArray), gl.STATIC_DRAW );
    gl.bindBuffer( gl.ARRAY_BUFFER, vBuffer );
    gl.bufferData( gl.ARRAY_BUFFER, flatten(pointsArray), gl.STATIC_DRAW );
    gl.bindBuffer( gl.ARRAY_BUFFER, cBuffer );
    gl.bufferData( gl.ARRAY_BUFFER, flatten(colorsArray), gl.STATIC_DRAW );
}

// ---------------------------------------------------------------------
// 7. 고도 API (OpenTopoData ETOPO1, 100개씩 1초 간격)
// ---------------------------------------------------------------------
function sleep(ms) { return new Promise(function (ok) { setTimeout(ok, ms); }); }

async function loadElevation() {
    var locs = [];
    for ( var i = 0; i < NLAT; i++ )
        for ( var j = 0; j < NLON; j++ )
            locs.push( [ -90 + i * LAT_STEP, -180 + j * LON_STEP ] );

    var out = [];
    for ( var s = 0; s < locs.length; s += 100 ) {
        var part = locs.slice(s, s + 100);
        var q = part.map(function (l) { return l[0] + "," + l[1]; }).join("|");
        var res = await fetch("https://api.opentopodata.org/v1/etopo1?locations=" + q);
        var data = await res.json();
        data.results.forEach(function (r) { out.push(r.elevation); });
        await sleep(1100);
    }
    elevGrid = new Float32Array(out);
}

// ---------------------------------------------------------------------
// 8. init (shadedSphere4 순서)
// ---------------------------------------------------------------------
window.onload = function init() {
    canvas = document.getElementById( "gl-canvas" );
    gl = WebGLUtils.setupWebGL( canvas );
    if ( !gl ) { alert( "WebGL isn't available" ); }

    gl.viewport( 0, 0, canvas.width, canvas.height );
    gl.clearColor( 0.0, 0.0, 0.0, 1.0 );
    gl.enable( gl.DEPTH_TEST );

    program = initShaders( gl, "vertex-shader", "fragment-shader" );
    gl.useProgram( program );

    nBuffer = gl.createBuffer();
    gl.bindBuffer( gl.ARRAY_BUFFER, nBuffer );
    var vNormal = gl.getAttribLocation( program, "vNormal" );
    gl.vertexAttribPointer( vNormal, 4, gl.FLOAT, false, 0, 0 );
    gl.enableVertexAttribArray( vNormal );

    vBuffer = gl.createBuffer();
    gl.bindBuffer( gl.ARRAY_BUFFER, vBuffer );
    var vPosition = gl.getAttribLocation( program, "vPosition" );
    gl.vertexAttribPointer( vPosition, 4, gl.FLOAT, false, 0, 0 );
    gl.enableVertexAttribArray( vPosition );

    cBuffer = gl.createBuffer();
    gl.bindBuffer( gl.ARRAY_BUFFER, cBuffer );
    var vColor = gl.getAttribLocation( program, "vColor" );
    gl.vertexAttribPointer( vColor, 4, gl.FLOAT, false, 0, 0 );
    gl.enableVertexAttribArray( vColor );

    modelViewMatrixLoc  = gl.getUniformLocation( program, "modelViewMatrix" );
    projectionMatrixLoc = gl.getUniformLocation( program, "projectionMatrix" );
    normalMatrixLoc     = gl.getUniformLocation( program, "normalMatrix" );
    lightPositionLoc    = gl.getUniformLocation( program, "lightPosition" );

    gl.uniform4fv( gl.getUniformLocation(program, "lightAmbient"),  flatten(vec4(0.15, 0.15, 0.15, 1.0)) );
    gl.uniform4fv( gl.getUniformLocation(program, "lightDiffuse"),  flatten(vec4(1.0, 1.0, 1.0, 1.0)) );
    gl.uniform4fv( gl.getUniformLocation(program, "lightSpecular"), flatten(vec4(0.5, 0.5, 0.5, 1.0)) );
    gl.uniform1f(  gl.getUniformLocation(program, "shininess"), 20.0 );

    gl.uniformMatrix4fv( projectionMatrixLoc, false, flatten( ortho(-1.5, 1.5, -1.5, 1.5, -10, 10) ) );

    document.getElementById("spinSlider").oninput = function (e) { spinSpeed = parseFloat(e.target.value); };
    document.getElementById("exSlider").onchange = function (e) {
        exaggeration = parseFloat(e.target.value);
        rebuild();
    };
    document.getElementById("subSlider").onchange = function (e) {
        numTimesToSubdivide = parseInt(e.target.value);
        rebuild();
    };

    rebuild();
    render();

    loadElevation().then(rebuild);
};

// ---------------------------------------------------------------------
// 9. render
// ---------------------------------------------------------------------
function render() {
    gl.clear( gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT );

    spin += spinSpeed;
    sunAngle += 0.05;

    var eye = vec3( 0.0, 0.8, 3.0 );
    var modelViewMatrix = lookAt( eye, vec3(0, 0, 0), vec3(0, 1, 0) );
    modelViewMatrix = mult( modelViewMatrix, rotate( TILT, [0, 0, 1] ) );
    modelViewMatrix = mult( modelViewMatrix, rotate( spin, [0, 1, 0] ) );

    // 법선 행렬 (shadedSphere4와 같은 방법)
    var normalMatrix = [
        vec3(modelViewMatrix[0][0], modelViewMatrix[0][1], modelViewMatrix[0][2]),
        vec3(modelViewMatrix[1][0], modelViewMatrix[1][1], modelViewMatrix[1][2]),
        vec3(modelViewMatrix[2][0], modelViewMatrix[2][1], modelViewMatrix[2][2])
    ];

    gl.uniformMatrix4fv( modelViewMatrixLoc, false, flatten(modelViewMatrix) );
    gl.uniformMatrix3fv( normalMatrixLoc, false, flatten(normalMatrix) );

    var sa = radians(sunAngle);
    gl.uniform4fv( lightPositionLoc, flatten( vec4( Math.sin(sa), 0.0, Math.cos(sa), 0.0 ) ) );

    gl.drawArrays( gl.TRIANGLES, 0, pointsArray.length );
    window.requestAnimFrame( render );
}
