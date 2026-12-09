/*
 * planets.js — 행성 데이터 테이블
 * ------------------------------------------------------------
 * radius, orbitRadius : 화면에서 쓰는 크기·궤도 반지름 (관찰용으로 조정한 비율, 실제 비율 아님)
 * orbitPeriod         : 공전 주기 [지구 일] (실제 값)
 * rotationPeriod      : 자전 주기 [지구 일] (실제 값, 음수 = 역방향 자전)
 * tilt                : 자전축 기울기 [도] (실제 값)
 * 텍스쳐는 textures.js가 key 이름으로 텍셀 배열을 계산해 만든다 (이미지 파일을 쓰지 않음)
 * shininess, specular : 물질 속성 (정반사 지수, 정반사 계수)
 * info                : 정보 패널에 보여 줄 실제 수치
 */

var SUN = {
    name: "태양", key: "sun",
    radius: 3.0,
    rotationPeriod: 25.4, tilt: 7.25,

    emission: [1.0, 0.95, 0.85],
    info: { "반지름": "696,340 km", "자전 주기": "25.4일 (적도)", "표면 온도": "약 5,500 °C", "설명": "태양계 질량의 99.8%. 이 장면의 유일한 점광원이며 방사 항으로 스스로 빛남" }
};

var PLANETS = [
    {
        name: "수성", key: "mercury",
        radius: 0.38, orbitRadius: 6.0,
        orbitPeriod: 88.0, rotationPeriod: 58.6, tilt: 0.03,
 shininess: 10.0, specular: 0.10,
        info: { "반지름": "2,440 km", "태양과의 거리": "0.39 AU", "공전 주기": "88일", "자전 주기": "58.6일", "자전축 기울기": "0.03°", "위성": "0개" }
    },
    {
        name: "금성", key: "venus",
        radius: 0.95, orbitRadius: 8.5,
        orbitPeriod: 224.7, rotationPeriod: -243.0, tilt: 177.4,
 shininess: 20.0, specular: 0.15,
        info: { "반지름": "6,052 km", "태양과의 거리": "0.72 AU", "공전 주기": "225일", "자전 주기": "243일 (역방향)", "자전축 기울기": "177.4°", "위성": "0개" }
    },
    {
        name: "지구", key: "earth",
        radius: 1.0, orbitRadius: 11.5,
        orbitPeriod: 365.25, rotationPeriod: 1.0, tilt: 23.44,
 shininess: 40.0, specular: 0.35,
                info: { "반지름": "6,371 km", "태양과의 거리": "1.00 AU", "공전 주기": "365.25일", "자전 주기": "1일 (23시간 56분)", "자전축 기울기": "23.44°", "위성": "1개 (달)", "표현": "밤쪽 도시 불빛(다중 텍스쳐), 따로 도는 구름층, 바다만 반짝이는 정반사" }
    },
    {
        name: "화성", key: "mars",
        radius: 0.53, orbitRadius: 14.5,
        orbitPeriod: 687.0, rotationPeriod: 1.03, tilt: 25.19,
 shininess: 10.0, specular: 0.10,
        info: { "반지름": "3,390 km", "태양과의 거리": "1.52 AU", "공전 주기": "687일", "자전 주기": "1.03일", "자전축 기울기": "25.19°", "위성": "2개" }
    },
    {
        name: "목성", key: "jupiter",
        radius: 2.2, orbitRadius: 22.0,
        orbitPeriod: 4333.0, rotationPeriod: 0.41, tilt: 3.13,
 shininess: 20.0, specular: 0.15,
        info: { "반지름": "69,911 km", "태양과의 거리": "5.20 AU", "공전 주기": "11.86년", "자전 주기": "9시간 56분", "자전축 기울기": "3.13°", "위성": "95개" }
    },
    {
        name: "토성", key: "saturn",
        radius: 1.9, orbitRadius: 31.5,
        orbitPeriod: 10759.0, rotationPeriod: 0.44, tilt: 26.73,
 shininess: 20.0, specular: 0.15,
        ring: { inner: 1.25, outer: 2.3 },
        info: { "반지름": "58,232 km", "태양과의 거리": "9.54 AU", "공전 주기": "29.46년", "자전 주기": "10시간 33분", "자전축 기울기": "26.73°", "위성": "146개" }
    },
    {
        name: "천왕성", key: "uranus",
        radius: 1.3, orbitRadius: 38.0,
        orbitPeriod: 30687.0, rotationPeriod: -0.72, tilt: 97.77,
 shininess: 30.0, specular: 0.20,
        info: { "반지름": "25,362 km", "태양과의 거리": "19.2 AU", "공전 주기": "84.0년", "자전 주기": "17시간 14분 (역방향)", "자전축 기울기": "97.77°", "위성": "28개" }
    },
    {
        name: "해왕성", key: "neptune",
        radius: 1.25, orbitRadius: 43.5,
        orbitPeriod: 60190.0, rotationPeriod: 0.67, tilt: 28.32,
 shininess: 30.0, specular: 0.20,
        info: { "반지름": "24,622 km", "태양과의 거리": "30.1 AU", "공전 주기": "164.8년", "자전 주기": "16시간 6분", "자전축 기울기": "28.32°", "위성": "16개" }
    }
];

/*
 * 위성: 계층 모델 (Chap9 figure의 행렬 스택) — 행성의 공전 틀 아래에 위성 공전 변환을 붙임
 * parentKey     : 어느 행성을 도는지
 * orbitRadius   : 행성 중심에서의 거리 (관찰용 비율)
 * displayPeriod : 화면에서 쓰는 공전 주기 [시뮬레이션 일].
 * inclination   : 공전 궤도면 기울기 [도]
 * 위성은 동주기 자전(늘 같은 면이 행성을 향함)으로 그림
 */
var MOONS = [
    {
        name: "달", key: "moon", parentKey: "earth",
        radius: 0.27, orbitRadius: 2.0, displayPeriod: 27.32, inclination: 5.14,
 shininess: 5.0, specular: 0.05,
        info: { "반지름": "1,737 km", "지구와의 거리": "384,400 km", "공전 주기": "27.3일", "자전": "동주기 자전 (늘 같은 면이 지구를 향함)", "설명": "행렬 스택으로 지구의 공전 틀 아래에 달을 붙임. V 키로 지구에서 위상 관찰" }
    }
];
// 시뮬레이션 속도 설정
var DAYS_PER_SECOND = 20.0;   // 배속 1배일 때 1초에 흐르는 시뮬레이션 날짜 수
var SPIN_SCALE = 0.01;        // 자전 속도를 눈으로 볼 수 있게 줄이는 비율 (실제대로면 너무 빨라 깜빡거림)
