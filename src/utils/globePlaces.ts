/**
 * Geographic coordinate catalog and city/state/datacenter resolver for the 3D globe.
 * Country/region fallback coordinates ported from Sa3ura/cfsm-theme-glyphscape (MIT License),
 * extended with global VPS/cloud city & sub-region lookup for accurate server placement.
 */

export interface ResolvedGlobePlace {
  /** Stable grouping key (e.g. `CN:guangzhou`, `US:los-angeles`, `ES`). */
  key: string;
  /** ISO 3166-1 alpha-2 country/region code. */
  code: string;
  lat: number;
  lon: number;
  precision: "custom" | "city" | "state" | "country";
}

const PLACES: Record<string, readonly [number, number]> = {
  // East Asia
  CN: [39.9, 116.4], HK: [22.3, 114.2], MO: [22.2, 113.5], TW: [25.0, 121.5], JP: [35.68, 139.69],
  KR: [37.57, 126.98], KP: [39.0, 125.8], MN: [47.9, 106.9],
  // South-East Asia
  SG: [1.35, 103.82], MY: [3.14, 101.69], TH: [13.76, 100.5], VN: [21.03, 105.85], PH: [14.6, 120.98],
  ID: [-6.21, 106.85], KH: [11.6, 104.9], LA: [18.0, 102.6], MM: [19.8, 96.1], BN: [4.9, 114.9], TL: [-8.6, 125.6],
  // South and Central Asia
  IN: [19.08, 72.88], PK: [33.7, 73.1], BD: [23.8, 90.4], LK: [6.9, 79.9], NP: [27.7, 85.3], BT: [27.5, 89.6],
  MV: [4.2, 73.5], AF: [34.5, 69.2], KZ: [51.2, 71.4], UZ: [41.3, 69.3], KG: [42.9, 74.6], TJ: [38.6, 68.8],
  TM: [37.9, 58.4],
  // West Asia
  AE: [25.2, 55.27], SA: [24.71, 46.68], QA: [25.3, 51.5], KW: [29.4, 48.0], BH: [26.2, 50.6], OM: [23.6, 58.4],
  YE: [15.4, 44.2], IL: [32.09, 34.78], PS: [31.9, 35.2], JO: [31.9, 35.9], LB: [33.9, 35.5], SY: [33.5, 36.3],
  IQ: [33.3, 44.4], IR: [35.7, 51.4], TR: [41.01, 28.98], CY: [35.2, 33.4], GE: [41.7, 44.8], AM: [40.2, 44.5],
  AZ: [40.4, 49.9],
  // Europe
  GB: [51.51, -0.13], IE: [53.35, -6.26], FR: [48.86, 2.35], DE: [50.11, 8.68], NL: [52.37, 4.9], BE: [50.85, 4.35],
  LU: [49.61, 6.13], CH: [47.37, 8.54], AT: [48.21, 16.37], LI: [47.1, 9.5], MC: [43.7, 7.4], ES: [40.42, -3.7],
  PT: [38.72, -9.14], AD: [42.5, 1.5], IT: [45.46, 9.19], MT: [35.9, 14.5], SM: [43.9, 12.4], VA: [41.9, 12.45],
  GR: [37.98, 23.73], AL: [41.3, 19.8], MK: [42.0, 21.4], RS: [44.8, 20.5], ME: [42.4, 19.3], BA: [43.9, 18.4],
  HR: [45.8, 16.0], SI: [46.1, 14.5], XK: [42.7, 21.2], BG: [42.7, 23.32], RO: [44.43, 26.1], MD: [47.0, 28.9],
  UA: [50.45, 30.52], BY: [53.9, 27.6], PL: [52.23, 21.01], CZ: [50.08, 14.44], SK: [48.1, 17.1], HU: [47.5, 19.04],
  LT: [54.69, 25.28], LV: [56.95, 24.11], EE: [59.44, 24.75], FI: [60.17, 24.94], SE: [59.33, 18.07], NO: [59.91, 10.75],
  DK: [55.68, 12.57], IS: [64.15, -21.94], FO: [62.0, -6.8], GI: [36.1, -5.4], IM: [54.2, -4.5], JE: [49.2, -2.1],
  GG: [49.5, -2.5], RU: [55.76, 37.62], GL: [64.2, -51.7], EU: [50.11, 8.68],
  // North and Central America, the Caribbean
  US: [39.0, -97.0], CA: [43.65, -79.38], MX: [19.43, -99.13], GT: [14.6, -90.5], BZ: [17.3, -88.8],
  SV: [13.7, -89.2], HN: [14.1, -87.2], NI: [12.1, -86.3], CR: [9.9, -84.1], PA: [9.0, -79.5], CU: [23.1, -82.4],
  JM: [18.0, -76.8], HT: [18.5, -72.3], DO: [18.5, -69.9], PR: [18.4, -66.1], BS: [25.1, -77.3],
  BB: [13.1, -59.6], TT: [10.7, -61.5], BM: [32.3, -64.8], KY: [19.3, -81.4], VG: [18.4, -64.6],
  VI: [18.3, -64.9], CW: [12.1, -68.9], AW: [12.5, -70.0],
  // South America
  BR: [-23.55, -46.63], AR: [-34.6, -58.38], CL: [-33.45, -70.67], CO: [4.71, -74.07], PE: [-12.05, -77.04],
  VE: [10.5, -66.9], EC: [-0.2, -78.5], BO: [-16.5, -68.1], PY: [-25.3, -57.6], UY: [-34.9, -56.2],
  GY: [6.8, -58.2], SR: [5.9, -55.2], GF: [4.9, -52.3],
  // Africa
  ZA: [-26.2, 28.05], EG: [30.04, 31.24], NG: [6.52, 3.38], KE: [-1.29, 36.82], MA: [34.0, -6.8], DZ: [36.8, 3.1],
  TN: [36.8, 10.2], LY: [32.9, 13.2], ET: [9.0, 38.7], GH: [5.6, -0.2], CI: [5.3, -4.0], SN: [14.7, -17.4],
  TZ: [-6.8, 39.3], UG: [0.3, 32.6], RW: [-1.9, 30.1], AO: [-8.8, 13.2], MZ: [-25.9, 32.6], ZM: [-15.4, 28.3],
  ZW: [-17.8, 31.0], BW: [-24.7, 25.9], NA: [-22.6, 17.1], MU: [-20.2, 57.5], SC: [-4.6, 55.5],
  MG: [-18.9, 47.5], CM: [3.9, 11.5], CD: [-4.3, 15.3], CG: [-4.3, 15.2], SD: [15.6, 32.5], RE: [-20.9, 55.5],
  DJ: [11.6, 43.1], SO: [2.0, 45.3], ML: [12.6, -8.0], BF: [12.4, -1.5], NE: [13.5, 2.1], TD: [12.1, 15.0],
  BJ: [6.5, 2.6], TG: [6.1, 1.2], GA: [0.4, 9.5], MW: [-14.0, 33.8], LS: [-29.3, 27.5], SZ: [-26.3, 31.1],
  GM: [13.5, -16.6], GN: [9.6, -13.6], SL: [8.5, -13.2], LR: [6.3, -10.8], MR: [18.1, -15.9],
  CV: [14.9, -23.5], BI: [-3.4, 29.4], SS: [4.9, 31.6], ER: [15.3, 38.9],
  // Oceania
  AU: [-33.87, 151.21], NZ: [-36.85, 174.76], FJ: [-18.1, 178.4], PG: [-9.4, 147.2], NC: [-22.3, 166.5],
  PF: [-17.5, -149.6], GU: [13.5, 144.8], WS: [-13.8, -171.8], TO: [-21.1, -175.2], VU: [-17.7, 168.3],
  SB: [-9.4, 160.0],
};

interface SubPlaceRule {
  slug: string;
  country: string;
  lat: number;
  lon: number;
  precision: "city" | "state";
  pattern: RegExp;
}

function asciiPattern(terms: readonly string[]): RegExp {
  const escaped = terms.map((t) =>
    t.replace(/[.*+?^${}()|[\]\\]/g, "\\$&").replace(/\s+/g, "[\\s_-]+"),
  );
  return new RegExp(`(?<![a-z0-9])(?:${escaped.join("|")})(?![a-z0-9])`, "i");
}

function mixedPattern(asciiTerms: readonly string[], cjkTerms: readonly string[]): RegExp {
  const parts: string[] = [];
  if (asciiTerms.length > 0) {
    const escaped = asciiTerms.map((t) =>
      t.replace(/[.*+?^${}()|[\]\\]/g, "\\$&").replace(/\s+/g, "[\\s_-]+"),
    );
    parts.push(`(?<![a-z0-9])(?:${escaped.join("|")})(?![a-z0-9])`);
  }
  if (cjkTerms.length > 0) {
    parts.push(`(?:${cjkTerms.join("|")})`);
  }
  return new RegExp(parts.join("|"), "i");
}

/**
 * Tier-1 city / datacenter hub rules (checked BEFORE Tier-2 state/province rules).
 * Country codes prevent cross-country false positives when a node's `region` is set.
 */
const CITY_RULES: readonly SubPlaceRule[] = [
  // China & Greater China
  { slug: "guangzhou", country: "CN", lat: 23.13, lon: 113.26, precision: "city", pattern: mixedPattern(["guangzhou", "canton"], ["广州"]) },
  { slug: "shenzhen", country: "CN", lat: 22.54, lon: 114.06, precision: "city", pattern: mixedPattern(["shenzhen", "szx"], ["深圳"]) },
  { slug: "shanghai", country: "CN", lat: 31.23, lon: 121.47, precision: "city", pattern: mixedPattern(["shanghai", "sha", "pvg"], ["上海"]) },
  { slug: "beijing", country: "CN", lat: 39.9, lon: 116.41, precision: "city", pattern: mixedPattern(["beijing", "pek"], ["北京"]) },
  { slug: "hangzhou", country: "CN", lat: 30.27, lon: 120.15, precision: "city", pattern: mixedPattern(["hangzhou", "hgh"], ["杭州"]) },
  { slug: "chengdu", country: "CN", lat: 30.57, lon: 104.07, precision: "city", pattern: mixedPattern(["chengdu", "ctu"], ["成都"]) },
  { slug: "chongqing", country: "CN", lat: 29.56, lon: 106.55, precision: "city", pattern: mixedPattern(["chongqing", "ckg"], ["重庆"]) },
  { slug: "nanjing", country: "CN", lat: 32.06, lon: 118.8, precision: "city", pattern: mixedPattern(["nanjing", "nkg"], ["南京"]) },
  { slug: "wuhan", country: "CN", lat: 30.59, lon: 114.31, precision: "city", pattern: mixedPattern(["wuhan", "wuh"], ["武汉"]) },
  { slug: "qingdao", country: "CN", lat: 36.07, lon: 120.38, precision: "city", pattern: mixedPattern(["qingdao"], ["青岛"]) },
  { slug: "ningbo", country: "CN", lat: 29.87, lon: 121.55, precision: "city", pattern: mixedPattern(["ningbo"], ["宁波"]) },
  { slug: "suzhou", country: "CN", lat: 31.3, lon: 120.59, precision: "city", pattern: mixedPattern(["suzhou"], ["苏州"]) },
  { slug: "xiamen", country: "CN", lat: 24.48, lon: 118.09, precision: "city", pattern: mixedPattern(["xiamen"], ["厦门"]) },
  { slug: "fuzhou", country: "CN", lat: 26.07, lon: 119.3, precision: "city", pattern: mixedPattern(["fuzhou"], ["福州"]) },
  { slug: "xian", country: "CN", lat: 34.34, lon: 108.94, precision: "city", pattern: mixedPattern(["xi'an", "xian"], ["西安"]) },
  { slug: "zhengzhou", country: "CN", lat: 34.75, lon: 113.62, precision: "city", pattern: mixedPattern(["zhengzhou"], ["郑州"]) },
  { slug: "tianjin", country: "CN", lat: 39.08, lon: 117.2, precision: "city", pattern: mixedPattern(["tianjin"], ["天津"]) },
  { slug: "heyuan", country: "CN", lat: 23.74, lon: 114.7, precision: "city", pattern: mixedPattern(["heyuan"], ["河源"]) },
  { slug: "zhangjiakou", country: "CN", lat: 40.82, lon: 114.89, precision: "city", pattern: mixedPattern(["zhangjiakou"], ["张家口"]) },
  { slug: "hohhot", country: "CN", lat: 40.84, lon: 111.75, precision: "city", pattern: mixedPattern(["hohhot", "huhehaote"], ["呼和浩特"]) },
  { slug: "ulanqab", country: "CN", lat: 41.0, lon: 113.13, precision: "city", pattern: mixedPattern(["ulanqab", "wulanchabu"], ["乌兰察布"]) },
  { slug: "zhenjiang", country: "CN", lat: 32.19, lon: 119.43, precision: "city", pattern: mixedPattern(["zhenjiang"], ["镇江"]) },
  { slug: "suqian", country: "CN", lat: 33.96, lon: 118.28, precision: "city", pattern: mixedPattern(["suqian"], ["宿迁"]) },
  { slug: "hong-kong", country: "HK", lat: 22.32, lon: 114.17, precision: "city", pattern: mixedPattern(["hong kong", "hongkong", "hkg"], ["香港"]) },
  { slug: "taipei", country: "TW", lat: 25.03, lon: 121.57, precision: "city", pattern: mixedPattern(["taipei", "tpe"], ["台北", "臺北"]) },
  { slug: "kaohsiung", country: "TW", lat: 22.63, lon: 120.3, precision: "city", pattern: mixedPattern(["kaohsiung"], ["高雄"]) },
  { slug: "macau", country: "MO", lat: 22.2, lon: 113.54, precision: "city", pattern: mixedPattern(["macau", "macao"], ["澳门", "澳門"]) },

  // Japan
  { slug: "tokyo", country: "JP", lat: 35.68, lon: 139.69, precision: "city", pattern: mixedPattern(["tokyo", "tyo", "nrt", "hnd", "jpty"], ["东京", "東京"]) },
  { slug: "osaka", country: "JP", lat: 34.69, lon: 135.5, precision: "city", pattern: mixedPattern(["osaka", "osa", "kix"], ["大阪"]) },
  { slug: "fukuoka", country: "JP", lat: 33.59, lon: 130.4, precision: "city", pattern: mixedPattern(["fukuoka", "fuk"], ["福冈", "福岡"]) },
  { slug: "sapporo", country: "JP", lat: 43.06, lon: 141.35, precision: "city", pattern: mixedPattern(["sapporo"], ["札幌"]) },
  { slug: "nagoya", country: "JP", lat: 35.18, lon: 136.91, precision: "city", pattern: mixedPattern(["nagoya"], ["名古屋"]) },

  // South Korea
  { slug: "seoul", country: "KR", lat: 37.57, lon: 126.98, precision: "city", pattern: mixedPattern(["seoul", "icn", "sel"], ["首尔", "首爾"]) },
  { slug: "chuncheon", country: "KR", lat: 37.88, lon: 127.73, precision: "city", pattern: mixedPattern(["chuncheon"], ["春川"]) },
  { slug: "busan", country: "KR", lat: 35.18, lon: 129.08, precision: "city", pattern: mixedPattern(["busan"], ["釜山"]) },

  // United States
  { slug: "los-angeles", country: "US", lat: 34.05, lon: -118.24, precision: "city", pattern: mixedPattern(["los angeles", "losangeles", "lax"], ["洛杉矶", "洛杉磯"]) },
  { slug: "irvine", country: "US", lat: 33.68, lon: -117.83, precision: "city", pattern: mixedPattern(["irvine"], ["尔湾", "爾灣"]) },
  { slug: "san-jose", country: "US", lat: 37.34, lon: -121.89, precision: "city", pattern: mixedPattern(["san jose", "sanjose", "sjc", "silicon valley", "santa clara"], ["圣何塞", "聖荷西", "硅谷"]) },
  { slug: "san-francisco", country: "US", lat: 37.77, lon: -122.42, precision: "city", pattern: mixedPattern(["san francisco", "sfo"], ["旧金山", "三藩市"]) },
  { slug: "fremont", country: "US", lat: 37.55, lon: -121.99, precision: "city", pattern: mixedPattern(["fremont"], ["弗里蒙特"]) },
  { slug: "san-diego", country: "US", lat: 32.72, lon: -117.16, precision: "city", pattern: mixedPattern(["san diego"], ["圣地亚哥"]) },
  { slug: "seattle", country: "US", lat: 47.61, lon: -122.33, precision: "city", pattern: mixedPattern(["seattle"], ["西雅图", "西雅圖"]) },
  { slug: "portland", country: "US", lat: 45.52, lon: -122.68, precision: "city", pattern: mixedPattern(["portland", "hillsboro"], ["波特兰"]) },
  { slug: "las-vegas", country: "US", lat: 36.17, lon: -115.14, precision: "city", pattern: mixedPattern(["las vegas", "vegas"], ["拉斯维加斯"]) },
  { slug: "phoenix", country: "US", lat: 33.45, lon: -112.07, precision: "city", pattern: mixedPattern(["phoenix"], ["凤凰城"]) },
  { slug: "salt-lake-city", country: "US", lat: 40.76, lon: -111.89, precision: "city", pattern: mixedPattern(["salt lake", "slc"], ["盐湖城"]) },
  { slug: "denver", country: "US", lat: 39.74, lon: -104.99, precision: "city", pattern: mixedPattern(["denver"], ["丹佛"]) },
  { slug: "dallas", country: "US", lat: 32.78, lon: -96.8, precision: "city", pattern: mixedPattern(["dallas", "dfw"], ["达拉斯"]) },
  { slug: "houston", country: "US", lat: 29.76, lon: -95.37, precision: "city", pattern: mixedPattern(["houston"], ["休斯顿"]) },
  { slug: "chicago", country: "US", lat: 41.88, lon: -87.63, precision: "city", pattern: mixedPattern(["chicago", "ord"], ["芝加哥"]) },
  { slug: "new-york", country: "US", lat: 40.71, lon: -74.01, precision: "city", pattern: mixedPattern(["new york", "newyork", "nyc", "jfk", "ewr", "secaucus", "piscataway"], ["纽约", "紐約"]) },
  { slug: "buffalo", country: "US", lat: 42.89, lon: -78.88, precision: "city", pattern: mixedPattern(["buffalo"], ["水牛城"]) },
  { slug: "ashburn", country: "US", lat: 39.04, lon: -77.49, precision: "city", pattern: mixedPattern(["ashburn", "iad", "reston", "washington dc"], ["阿什本", "华盛顿"]) },
  { slug: "atlanta", country: "US", lat: 33.75, lon: -84.39, precision: "city", pattern: mixedPattern(["atlanta", "atl"], ["亚特兰大"]) },
  { slug: "miami", country: "US", lat: 25.76, lon: -80.19, precision: "city", pattern: mixedPattern(["miami", "mia"], ["迈阿密"]) },
  { slug: "boston", country: "US", lat: 42.36, lon: -71.06, precision: "city", pattern: mixedPattern(["boston"], ["波士顿"]) },
  { slug: "kansas-city", country: "US", lat: 39.1, lon: -94.58, precision: "city", pattern: asciiPattern(["kansas city", "kansas"]) },
  { slug: "honolulu", country: "US", lat: 21.31, lon: -157.86, precision: "city", pattern: mixedPattern(["honolulu", "hawaii"], ["檀香山", "夏威夷"]) },

  // Europe
  { slug: "frankfurt", country: "DE", lat: 50.11, lon: 8.68, precision: "city", pattern: mixedPattern(["frankfurt", "fra"], ["法兰克福", "法蘭克福"]) },
  { slug: "nuremberg", country: "DE", lat: 49.45, lon: 11.08, precision: "city", pattern: mixedPattern(["nuremberg", "nuernberg", "nbg"], ["纽伦堡"]) },
  { slug: "falkenstein", country: "DE", lat: 50.48, lon: 12.37, precision: "city", pattern: asciiPattern(["falkenstein", "fsn"]) },
  { slug: "munich", country: "DE", lat: 48.14, lon: 11.58, precision: "city", pattern: mixedPattern(["munich", "muenchen"], ["慕尼黑"]) },
  { slug: "berlin", country: "DE", lat: 52.52, lon: 13.41, precision: "city", pattern: mixedPattern(["berlin"], ["柏林"]) },
  { slug: "dusseldorf", country: "DE", lat: 51.23, lon: 6.77, precision: "city", pattern: mixedPattern(["dusseldorf", "duesseldorf"], ["杜塞尔多夫"]) },
  { slug: "madrid", country: "ES", lat: 40.42, lon: -3.7, precision: "city", pattern: mixedPattern(["madrid"], ["马德里", "馬德里"]) },
  { slug: "barcelona", country: "ES", lat: 41.39, lon: 2.17, precision: "city", pattern: mixedPattern(["barcelona", "bcn"], ["巴塞罗那", "巴塞隆納"]) },
  { slug: "valencia", country: "ES", lat: 39.47, lon: -0.38, precision: "city", pattern: mixedPattern(["valencia"], ["瓦伦西亚"]) },
  { slug: "london", country: "GB", lat: 51.51, lon: -0.13, precision: "city", pattern: mixedPattern(["london", "lon", "lhr"], ["伦敦", "倫敦"]) },
  { slug: "manchester", country: "GB", lat: 53.48, lon: -2.24, precision: "city", pattern: mixedPattern(["manchester"], ["曼彻斯特"]) },
  { slug: "coventry", country: "GB", lat: 52.41, lon: -1.51, precision: "city", pattern: asciiPattern(["coventry"]) },
  { slug: "paris", country: "FR", lat: 48.86, lon: 2.35, precision: "city", pattern: mixedPattern(["paris", "cdg"], ["巴黎"]) },
  { slug: "marseille", country: "FR", lat: 43.3, lon: 5.37, precision: "city", pattern: mixedPattern(["marseille"], ["马赛"]) },
  { slug: "strasbourg", country: "FR", lat: 48.57, lon: 7.75, precision: "city", pattern: asciiPattern(["strasbourg", "sbg"]) },
  { slug: "roubaix", country: "FR", lat: 50.69, lon: 3.17, precision: "city", pattern: asciiPattern(["roubaix", "rbx"]) },
  { slug: "gravelines", country: "FR", lat: 50.99, lon: 2.13, precision: "city", pattern: asciiPattern(["gravelines", "gra"]) },
  { slug: "amsterdam", country: "NL", lat: 52.37, lon: 4.9, precision: "city", pattern: mixedPattern(["amsterdam", "ams"], ["阿姆斯特丹"]) },
  { slug: "rotterdam", country: "NL", lat: 51.92, lon: 4.48, precision: "city", pattern: mixedPattern(["rotterdam"], ["鹿特丹"]) },
  { slug: "eygelshoven", country: "NL", lat: 50.89, lon: 6.06, precision: "city", pattern: asciiPattern(["eygelshoven"]) },
  { slug: "zurich", country: "CH", lat: 47.37, lon: 8.54, precision: "city", pattern: mixedPattern(["zurich", "zuerich"], ["苏黎世"]) },
  { slug: "geneva", country: "CH", lat: 46.2, lon: 6.14, precision: "city", pattern: mixedPattern(["geneva"], ["日内瓦"]) },
  { slug: "vienna", country: "AT", lat: 48.21, lon: 16.37, precision: "city", pattern: mixedPattern(["vienna", "wien"], ["维也纳"]) },
  { slug: "milan", country: "IT", lat: 45.46, lon: 9.19, precision: "city", pattern: mixedPattern(["milan", "milano"], ["米兰"]) },
  { slug: "rome", country: "IT", lat: 41.9, lon: 12.5, precision: "city", pattern: mixedPattern(["rome", "roma"], ["罗马"]) },
  { slug: "warsaw", country: "PL", lat: 52.23, lon: 21.01, precision: "city", pattern: mixedPattern(["warsaw", "waw"], ["华沙"]) },
  { slug: "helsinki", country: "FI", lat: 60.17, lon: 24.94, precision: "city", pattern: mixedPattern(["helsinki"], ["赫尔辛基"]) },
  { slug: "stockholm", country: "SE", lat: 59.33, lon: 18.07, precision: "city", pattern: mixedPattern(["stockholm", "arn"], ["斯德哥尔摩"]) },
  { slug: "oslo", country: "NO", lat: 59.91, lon: 10.75, precision: "city", pattern: mixedPattern(["oslo"], ["奥斯陆"]) },
  { slug: "dublin", country: "IE", lat: 53.35, lon: -6.26, precision: "city", pattern: mixedPattern(["dublin"], ["都柏林"]) },
  { slug: "lisbon", country: "PT", lat: 38.72, lon: -9.14, precision: "city", pattern: mixedPattern(["lisbon"], ["里斯本"]) },
  { slug: "moscow", country: "RU", lat: 55.76, lon: 37.62, precision: "city", pattern: mixedPattern(["moscow"], ["莫斯科"]) },
  { slug: "st-petersburg", country: "RU", lat: 59.93, lon: 30.34, precision: "city", pattern: mixedPattern(["saint petersburg", "st petersburg"], ["圣彼得堡"]) },
  { slug: "novosibirsk", country: "RU", lat: 55.01, lon: 82.93, precision: "city", pattern: mixedPattern(["novosibirsk"], ["新西伯利亚"]) },
  { slug: "khabarovsk", country: "RU", lat: 48.48, lon: 135.08, precision: "city", pattern: mixedPattern(["khabarovsk"], ["伯力", "哈巴罗夫斯克"]) },
  { slug: "vladivostok", country: "RU", lat: 43.12, lon: 131.89, precision: "city", pattern: mixedPattern(["vladivostok"], ["海参崴"]) },
  { slug: "istanbul", country: "TR", lat: 41.01, lon: 28.98, precision: "city", pattern: mixedPattern(["istanbul"], ["伊斯坦布尔"]) },

  // SE Asia / South Asia / Middle East / Oceania / Canada / LatAm / Africa
  { slug: "singapore", country: "SG", lat: 1.35, lon: 103.82, precision: "city", pattern: mixedPattern(["singapore", "sgp"], ["新加坡", "狮城"]) },
  { slug: "kuala-lumpur", country: "MY", lat: 3.14, lon: 101.69, precision: "city", pattern: mixedPattern(["kuala lumpur", "kul"], ["吉隆坡"]) },
  { slug: "bangkok", country: "TH", lat: 13.76, lon: 100.5, precision: "city", pattern: mixedPattern(["bangkok", "bkk"], ["曼谷"]) },
  { slug: "jakarta", country: "ID", lat: -6.21, lon: 106.85, precision: "city", pattern: mixedPattern(["jakarta"], ["雅加达"]) },
  { slug: "ho-chi-minh", country: "VN", lat: 10.82, lon: 106.63, precision: "city", pattern: mixedPattern(["ho chi minh", "saigon"], ["胡志明"]) },
  { slug: "hanoi", country: "VN", lat: 21.03, lon: 105.85, precision: "city", pattern: mixedPattern(["hanoi"], ["河内"]) },
  { slug: "manila", country: "PH", lat: 14.6, lon: 120.98, precision: "city", pattern: mixedPattern(["manila"], ["马尼拉"]) },
  { slug: "sydney", country: "AU", lat: -33.87, lon: 151.21, precision: "city", pattern: mixedPattern(["sydney", "syd"], ["悉尼"]) },
  { slug: "melbourne", country: "AU", lat: -37.81, lon: 144.96, precision: "city", pattern: mixedPattern(["melbourne", "mel"], ["墨尔本"]) },
  { slug: "perth", country: "AU", lat: -31.95, lon: 115.86, precision: "city", pattern: mixedPattern(["perth"], ["珀斯"]) },
  { slug: "auckland", country: "NZ", lat: -36.85, lon: 174.76, precision: "city", pattern: mixedPattern(["auckland"], ["奥克兰"]) },
  { slug: "toronto", country: "CA", lat: 43.65, lon: -79.38, precision: "city", pattern: mixedPattern(["toronto", "yyz"], ["多伦多"]) },
  { slug: "vancouver", country: "CA", lat: 49.28, lon: -123.12, precision: "city", pattern: mixedPattern(["vancouver", "yvr"], ["温哥华"]) },
  { slug: "montreal", country: "CA", lat: 45.5, lon: -73.57, precision: "city", pattern: mixedPattern(["montreal", "beauharnois", "bhs"], ["蒙特利尔"]) },
  { slug: "mumbai", country: "IN", lat: 19.08, lon: 72.88, precision: "city", pattern: mixedPattern(["mumbai"], ["孟买"]) },
  { slug: "bangalore", country: "IN", lat: 12.97, lon: 77.59, precision: "city", pattern: mixedPattern(["bangalore", "bengaluru"], ["班加罗尔"]) },
  { slug: "delhi", country: "IN", lat: 28.61, lon: 77.21, precision: "city", pattern: mixedPattern(["new delhi", "delhi"], ["新德里"]) },
  { slug: "dubai", country: "AE", lat: 25.2, lon: 55.27, precision: "city", pattern: mixedPattern(["dubai", "dxb"], ["迪拜"]) },
  { slug: "sao-paulo", country: "BR", lat: -23.55, lon: -46.63, precision: "city", pattern: mixedPattern(["sao paulo", "são paulo"], ["圣保罗"]) },
  { slug: "johannesburg", country: "ZA", lat: -26.2, lon: 28.05, precision: "city", pattern: mixedPattern(["johannesburg"], ["约翰内斯堡"]) },
];

/** Tier-2 state/province rules (only used when no specific Tier-1 city matched). */
const STATE_RULES: readonly SubPlaceRule[] = [
  { slug: "california", country: "US", lat: 37.34, lon: -121.89, precision: "state", pattern: mixedPattern(["california"], ["加州", "加利福尼亚"]) },
  { slug: "texas", country: "US", lat: 32.78, lon: -96.8, precision: "state", pattern: mixedPattern(["texas"], ["德州", "德克萨斯"]) },
  { slug: "virginia", country: "US", lat: 39.04, lon: -77.49, precision: "state", pattern: mixedPattern(["virginia"], ["弗吉尼亚"]) },
  { slug: "oregon", country: "US", lat: 45.52, lon: -122.68, precision: "state", pattern: mixedPattern(["oregon"], ["俄勒冈"]) },
  { slug: "new-jersey", country: "US", lat: 40.73, lon: -74.17, precision: "state", pattern: mixedPattern(["new jersey"], ["新泽西"]) },
  { slug: "florida", country: "US", lat: 25.76, lon: -80.19, precision: "state", pattern: mixedPattern(["florida"], ["佛罗里达"]) },
  { slug: "georgia-us", country: "US", lat: 33.75, lon: -84.39, precision: "state", pattern: mixedPattern(["georgia"], ["佐治亚"]) },
  { slug: "illinois", country: "US", lat: 41.88, lon: -87.63, precision: "state", pattern: mixedPattern(["illinois"], ["伊利诺伊"]) },
  { slug: "utah", country: "US", lat: 40.76, lon: -111.89, precision: "state", pattern: mixedPattern(["utah"], ["犹他"]) },
  { slug: "arizona", country: "US", lat: 33.45, lon: -112.07, precision: "state", pattern: mixedPattern(["arizona"], ["亚利桑那"]) },
  { slug: "nevada", country: "US", lat: 36.17, lon: -115.14, precision: "state", pattern: mixedPattern(["nevada"], ["内华达"]) },
  { slug: "washington", country: "US", lat: 47.61, lon: -122.33, precision: "state", pattern: mixedPattern(["washington"], ["华盛顿州"]) },
  { slug: "guangdong", country: "CN", lat: 23.13, lon: 113.26, precision: "state", pattern: mixedPattern(["guangdong"], ["广东", "廣東"]) },
  { slug: "zhejiang", country: "CN", lat: 30.27, lon: 120.15, precision: "state", pattern: mixedPattern(["zhejiang"], ["浙江"]) },
  { slug: "jiangsu", country: "CN", lat: 32.06, lon: 118.8, precision: "state", pattern: mixedPattern(["jiangsu"], ["江苏", "江蘇"]) },
  { slug: "sichuan", country: "CN", lat: 30.57, lon: 104.07, precision: "state", pattern: mixedPattern(["sichuan"], ["四川"]) },
];

const GEO_TAG_RE = /(?:^|[\s,;|；，])geo:(-?\d+(?:\.\d+)?)[,/](-?\d+(?:\.\d+)?)(?=$|[\s,;|；，])/i;

function isCountryCompatible(ruleCountry: string, regionCode: string): boolean {
  if (!regionCode) return true;
  if (ruleCountry === regionCode) return true;
  if (regionCode === "CN" && (ruleCountry === "HK" || ruleCountry === "MO" || ruleCountry === "TW")) {
    return true;
  }
  return false;
}

function matchSubPlace(
  text: string,
  regionCode: string,
): SubPlaceRule | undefined {
  if (!text) return undefined;
  for (const rule of CITY_RULES) {
    if (isCountryCompatible(rule.country, regionCode) && rule.pattern.test(text)) {
      return rule;
    }
  }
  for (const rule of STATE_RULES) {
    if (isCountryCompatible(rule.country, regionCode) && rule.pattern.test(text)) {
      return rule;
    }
  }
  return undefined;
}

/** Latitude and longitude for a country/region code, or undefined if absent. */
export function placeOf(code: string): readonly [number, number] | undefined {
  const key = code.toUpperCase();
  return Object.prototype.hasOwnProperty.call(PLACES, key) ? PLACES[key] : undefined;
}

/**
 * Resolve the most accurate globe coordinates for a server node:
 * 1. Explicit `geo:lat,lon` tag in tags/remark
 * 2. City or datacenter hub parsed from node name (or tags/remark), country-verified
 * 3. State / province parsed from node name (or tags/remark), country-verified
 * 4. Country capital / primary hub fallback from `PLACES`
 */
export function resolveGlobePlace(
  countryCode: string,
  name?: string,
  tags?: string,
  remark?: string,
): ResolvedGlobePlace | undefined {
  const code = countryCode.trim().toUpperCase();
  const metaText = `${tags ?? ""} ${remark ?? ""}`;

  const geoMatch = GEO_TAG_RE.exec(metaText) ?? (name ? GEO_TAG_RE.exec(name) : null);
  if (geoMatch) {
    const lat = Number(geoMatch[1]);
    const lon = Number(geoMatch[2]);
    if (Number.isFinite(lat) && Number.isFinite(lon) && lat >= -85 && lat <= 85 && lon >= -180 && lon <= 180) {
      const resolvedCode = code || "GEO";
      return {
        key: `${resolvedCode}:geo:${lat.toFixed(2)},${lon.toFixed(2)}`,
        code: resolvedCode,
        lat,
        lon,
        precision: "custom",
      };
    }
  }

  const trimmedName = name?.trim() ?? "";
  const matched =
    matchSubPlace(trimmedName, code) ??
    matchSubPlace(metaText.trim(), code);

  if (matched) {
    return {
      key: `${matched.country}:${matched.slug}`,
      code: matched.country,
      lat: matched.lat,
      lon: matched.lon,
      precision: matched.precision,
    };
  }

  if (!code) return undefined;
  const fallback = placeOf(code);
  if (!fallback) return undefined;
  return {
    key: code,
    code,
    lat: fallback[0],
    lon: fallback[1],
    precision: "country",
  };
}
