"use strict";

const $ = id => document.getElementById(id);
const METRICS = {
  u5: {name: "5세 미만 사망률", age: "5세 미만"},
  imr: {name: "영아 사망률", age: "1세 미만"},
  nmr: {name: "신생아 사망률", age: "생후 28일 미만"},
};
const formatRate = new Intl.NumberFormat("ko-KR", {minimumFractionDigits: 1, maximumFractionDigits: 1});
const names = new Intl.DisplayNames("ko", {type: "region", fallback: "none"});
const svgNS = "http://www.w3.org/2000/svg";
const state = {summary: null, metric: "u5", year: null, regions: [], vaccination: null, loadingVaccines: false};

function el(tag, text, className) {
  const node = document.createElement(tag);
  if (text != null) node.textContent = text;
  if (className) node.className = className;
  return node;
}

function svgNode(tag, attributes, text) {
  const node = document.createElementNS(svgNS, tag);
  for (const [key, value] of Object.entries(attributes)) node.setAttribute(key, value);
  if (text != null) node.textContent = text;
  return node;
}

function link(title, url, className) {
  const node = el("a", title, className);
  node.href = url;
  return node;
}

function fetchData(relativePath) {
  return fetch(relativePath).then(response => {
    if (!response.ok) throw new Error(`${relativePath} · HTTP ${response.status}`);
    return response.json();
  });
}

function rate(value) {
  return Number.isFinite(value) ? formatRate.format(value) : "—";
}

function setStatus(id, message, retry) {
  const output = $(id);
  output.replaceChildren(document.createTextNode(message));
  if (retry) {
    const button = el("button", "다시 불러오기", "download-button");
    button.type = "button";
    button.addEventListener("click", retry, {once: true});
    output.append(" ", button);
  }
}

function yearIndex() {
  return state.summary.years.indexOf(state.year);
}

function koreanName(country) {
  const overrides = {RKS: "코소보", KOR: "한국", PRK: "북한"};
  return overrides[country.code] ?? names.of(country.iso2) ?? country.name;
}

function chooseMetric(metric) {
  state.metric = metric;
  $("metric").value = metric;
  renderMortality();
}

function makeCards() {
  const cards = $("world-cards");
  for (const [metric, item] of Object.entries(METRICS)) {
    const card = el("button", null, "kpi");
    card.type = "button";
    card.dataset.metric = metric;
    card.append(el("span", item.name, "kpi-label"), el("span", "—", "kpi-value"),
      el("span", item.age, "kpi-note"));
    card.addEventListener("click", () => chooseMetric(metric));
    cards.append(card);
  }
}

function lineChart(target, series, label) {
  const w = Math.max(270, Math.min(1120, target.clientWidth || 720));
  const h = w < 520 ? 190 : 210;
  const p = {left: 35, right: 27, top: 14, bottom: 28};
  const years = state.summary.years;
  const valid = series.filter(Number.isFinite);
  if (!valid.length) {
    target.replaceChildren(el("p", "표시할 연간 추정치가 없습니다.", "muted"));
    return;
  }
  const lowYear = years[0], highYear = years.at(-1);
  const range = highYear - lowYear || 1;
  const roughStep = Math.max(.25, Math.max(...valid) / 4);
  const magnitude = 10 ** Math.floor(Math.log10(roughStep));
  const multiplier = [1, 2, 2.5, 5, 10].find(option => option * magnitude >= roughStep);
  const yMax = multiplier * magnitude * 4;
  const x = year => p.left + ((year - lowYear) / range) * (w - p.left - p.right);
  const y = value => h - p.bottom - (value / yMax) * (h - p.top - p.bottom);
  const node = svgNode("svg", {viewBox: `0 0 ${w} ${h}`, role: "img",
    "aria-label": `${label}, ${lowYear}~${highYear}년 추세`});
  for (let i = 0; i <= 4; i++) {
    const value = yMax * i / 4;
    node.append(svgNode("line", {x1: p.left, y1: y(value), x2: w - p.right, y2: y(value), class: "chart-grid"}),
      svgNode("text", {x: p.left - 6, y: y(value) + 4, "text-anchor": "end", class: "chart-label"}, Number(value.toFixed(2))));
  }
  const tickYears = years.filter(year => year === lowYear || year === highYear ||
    (year % 10 === 0 && year - lowYear >= 4 && highYear - year >= 4));
  for (const year of tickYears) {
    node.append(svgNode("text", {x: x(year), y: h - 7, "text-anchor": "middle", class: "chart-label"}, year));
  }
  const selectionX = x(state.year);
  node.append(svgNode("line", {x1: selectionX, y1: p.top, x2: selectionX, y2: h - p.bottom, class: "chart-now"}));
  let drawing = false;
  let path = "";
  series.forEach((value, i) => {
    if (!Number.isFinite(value)) { drawing = false; return; }
    path += `${drawing ? "L" : "M"}${x(years[i])},${y(value)}`;
    drawing = true;
  });
  node.append(svgNode("path", {d: path, class: "series-line"}));
  series.forEach((value, i) => {
    if (!Number.isFinite(value)) return;
    const selected = state.year === years[i];
    const dot = svgNode("circle", {cx: x(years[i]), cy: y(value), r: selected ? 5.5 : 2.3,
      class: selected ? "selected-point" : "series-point"});
    dot.append(svgNode("title", {}, `${years[i]}년 · ${rate(value)}`));
    node.append(dot);
  });
  target.replaceChildren(node);
}

function makeCountryTable(region) {
  const scroller = el("div", null, "table-scroll country-scroll");
  scroller.tabIndex = 0;
  scroller.setAttribute("role", "region");
  scroller.setAttribute("aria-label", `${region.name} 국가별 사망률`);
  const table = el("table");
  const head = table.createTHead().insertRow();
  const cols = [["", "국가·지역"], ...Object.entries(METRICS).map(([key, item]) => [key, item.age])];
  for (const [key, name] of cols) {
    const col = el("th", name, key ? "num" : "");
    col.scope = "col";
    col.dataset.metric = key;
    head.append(col);
  }
  const body = table.createTBody();
  scroller.append(table);
  return {scroller, head, body};
}

function renderCountryTrend(region) {
  const {chart, selected, countries} = region;
  chart.hidden = !selected || !region.details.open;
  if (chart.hidden) return;
  const country = countries.find(row => row.code === selected);
  const series = country.values[state.metric];
  const label = `${koreanName(country)} · ${METRICS[state.metric].name}`;
  const chartTitle = el("h3", label);
  const sub = el("p", `${state.year}년 · 출생아 1,000명당 ${rate(series[yearIndex()])}`, "small-note");
  const graphic = el("div", null, "trend");
  chart.replaceChildren(chartTitle, sub, graphic);
  lineChart(graphic, series, label);
}

function renderCountryRows(region) {
  if (!region.countries || !region.details.open) return;
  const i = yearIndex();
  const query = region.search.value.trim().toLocaleLowerCase("ko");
  const rows = region.countries.filter(country => [country.name, country.code, koreanName(country)]
    .some(value => value.toLocaleLowerCase("ko").includes(query)));
  rows.sort((a, b) => {
    const first = a.values[state.metric][i] ?? -1;
    const second = b.values[state.metric][i] ?? -1;
    return second - first || koreanName(a).localeCompare(koreanName(b), "ko");
  });
  for (const th of region.table.head.cells) {
    const active = th.dataset.metric === state.metric;
    th.classList.toggle("active-col", active);
    if (active) th.setAttribute("aria-sort", "descending");
    else th.removeAttribute("aria-sort");
  }
  const output = document.createDocumentFragment();
  for (const country of rows) {
    const row = el("tr");
    const heading = el("th");
    heading.scope = "row";
    const button = el("button", `${koreanName(country)} · ${country.code}`, "country-link");
    button.type = "button";
    button.title = country.name;
    button.addEventListener("click", () => {
      region.selected = country.code;
      renderCountryTrend(region);
      region.chart.scrollIntoView({block: "nearest"});
    });
    heading.append(button);
    row.append(heading);
    for (const metric of Object.keys(METRICS)) {
      row.append(el("td", rate(country.values[metric][i]), metric === state.metric ? "num active-col" : "num"));
    }
    output.append(row);
  }
  if (!rows.length) {
    const row = el("tr");
    const cell = el("td", "검색 조건에 맞는 국가·지역이 없습니다.");
    cell.colSpan = 4;
    row.append(cell);
    output.append(row);
  }
  region.table.body.replaceChildren(output);
}

async function loadRegion(region) {
  if (region.countries || region.loading || !region.details.open) return;
  region.loading = true;
  region.status.replaceChildren(document.createTextNode("국가별 자료를 불러오는 중입니다."));
  try {
    region.countries = await fetchData(`data/mortality/${region.id}.json`);
    region.status.textContent = "";
    region.search.disabled = false;
    region.table.scroller.hidden = false;
    renderCountryRows(region);
  } catch (error) {
    console.error(error);
    const retry = el("button", "다시 불러오기", "download-button");
    retry.type = "button";
    retry.addEventListener("click", () => loadRegion(region), {once: true});
    region.status.replaceChildren("국가별 자료를 불러오지 못했습니다. ", retry);
  } finally {
    region.loading = false;
  }
}

function makeRegions(continents) {
  for (const continent of continents) {
    const region = {...continent, countries: null, selected: null, loading: false};
    region.details = el("details", null, "region");
    const summary = el("summary");
    const title = el("span", region.name, "region-name");
    title.append(el("small", `${region.count}개 국가·지역`));
    const track = el("span", null, "bar-track");
    track.setAttribute("aria-hidden", "true");
    region.bar = el("span", null, "bar-fill");
    track.append(region.bar);
    region.rateNode = el("span", null, "region-value");
    const arrow = el("span", "⌄", "disclosure");
    arrow.setAttribute("aria-hidden", "true");
    summary.append(title, track, region.rateNode, arrow);
    region.details.append(summary);
    const body = el("div", null, "region-content");
    const toolbar = el("div", null, "country-tools");
    region.search = el("input");
    region.search.type = "search";
    region.search.placeholder = "국가명 또는 코드 검색";
    region.search.setAttribute("aria-label", `${region.name} 국가 검색`);
    region.search.disabled = true;
    region.search.addEventListener("input", () => renderCountryRows(region));
    const csv = link("연간 데이터 CSV", `data/mortality/${region.id}.csv`, "download-button");
    csv.download = `${region.id}-mortality.csv`;
    toolbar.append(region.search, csv);
    region.status = el("p", null, "status");
    region.status.setAttribute("role", "status");
    region.table = makeCountryTable(region);
    region.table.scroller.hidden = true;
    region.chart = el("div", null, "country-trend");
    region.chart.hidden = true;
    region.coverageNode = el("p", null, "small-note");
    body.append(toolbar, region.status, region.table.scroller, region.chart, region.coverageNode);
    region.details.append(body);
    region.details.addEventListener("toggle", () => {
      if (!region.details.open) return;
      loadRegion(region);
      renderCountryRows(region);
      renderCountryTrend(region);
    });
    $("continent-list").append(region.details);
    state.regions.push(region);
  }
}

function drawWorld() {
  if (!state.summary || $("mortality-view").hidden) return;
  lineChart($("world-trend"), state.summary.world[state.metric], `세계 ${METRICS[state.metric].name}`);
}

function renderMortality() {
  const i = yearIndex();
  const {years, world, release} = state.summary;
  for (const card of $("world-cards").children) {
    const metric = card.dataset.metric;
    card.setAttribute("aria-pressed", String(state.metric === metric));
    card.querySelector(".kpi-value").textContent = rate(world[metric][i]);
    card.querySelector(".kpi-note").textContent = `${state.year}년 · ${METRICS[metric].age}`;
  }
  const series = world[state.metric];
  $("trend-caption").textContent = `${METRICS[state.metric].name} · ${years[0]}년 ${rate(series[0])} → ${state.year}년 ${rate(series[i])}`;
  $("region-caption").textContent = `${state.year}년 ${METRICS[state.metric].name} · 대륙을 펼쳐 국가별 수치를 확인하세요.`;
  const allValues = state.regions.map(r => r.values[state.metric][i]).filter(Number.isFinite);
  const max = Math.max(1, ...allValues);
  for (const region of state.regions) {
    const value = region.values[state.metric][i];
    region.rateNode.textContent = rate(value);
    region.bar.style.width = `${(value ?? 0) / max * 100}%`;
    const covered = region.coverage[state.metric][i];
    region.coverageNode.textContent = Number.isFinite(covered)
      ? `대륙 집계에 포함된 출생아 비중 ${covered.toFixed(2)}% · 해당 연도 UN WPP 기준` : "";
    renderCountryRows(region);
    renderCountryTrend(region);
  }
  $("mortality-release").firstChild.textContent = `UN IGME ${release} 추정판 · ${years[0]}~${years.at(-1)}년  `;
  drawWorld();
}

async function initMortality() {
  setStatus("mortality-status", "사망률 데이터를 불러오는 중입니다.");
  try {
    state.summary = await fetchData("data/mortality/summary.json");
    state.year = state.summary.years.at(-1);
    makeCards();
    makeRegions(state.summary.continents);
    for (const year of [...state.summary.years].reverse()) {
      const option = el("option", `${year}년`);
      option.value = year;
      $("year").append(option);
    }
    $("year").addEventListener("change", event => {
      state.year = Number(event.target.value);
      renderMortality();
    });
    $("metric").addEventListener("change", event => chooseMetric(event.target.value));
    const csv = link("세계·대륙 CSV", "data/mortality/summary.csv");
    csv.download = "world-continent-mortality.csv";
    $("mortality-release").replaceChildren(document.createTextNode(""), csv);
    setStatus("mortality-status", "");
    $("mortality-content").hidden = false;
    renderMortality();
  } catch (error) {
    console.error(error);
    setStatus("mortality-status", "사망률 데이터를 불러오지 못했습니다.", initMortality);
  }
}

function timeline(stages) {
  const list = el("ol", null, "age-flow");
  for (const [age, entries] of stages) {
    const stage = el("li", null, "age-stage");
    const items = el("ul");
    for (const entry of entries) items.append(el("li", entry));
    stage.append(el("h3", age), items);
    list.append(stage);
  }
  return list;
}

function buildTable(headers, rows) {
  const table = el("table");
  const head = table.createTHead().insertRow();
  for (const label of headers) {
    const cell = el("th", label);
    cell.scope = "col";
    head.append(cell);
  }
  const body = table.createTBody();
  for (const items of rows) {
    const row = body.insertRow();
    items.forEach((label, i) => {
      const cell = el(i === 0 ? "th" : "td", label);
      if (i === 0) cell.scope = "row";
      row.append(cell);
    });
  }
  return table;
}

function renderWho(guidance) {
  const panel = el("section", null, "panel who-panel");
  panel.append(el("h2", "WHO 권고의 연령 흐름"),
    el("p", `WHO 정기 예방접종 요약표 · ${guidance.version}`, "muted"),
    timeline(guidance.timeline));
  const detailed = el("section", null, "panel who-panel who-table");
  const table = el("div", null, "table-scroll");
  table.tabIndex = 0;
  table.setAttribute("role", "region");
  table.setAttribute("aria-label", "WHO 백신별 권고 표");
  table.append(buildTable(["백신·감염병", "접종 시작", "기초 접종", "추가 접종·적용 조건"], guidance.recommendations));
  detailed.append(el("h2", "백신별 권고"), table);
  const conditional = el("section", null, "panel who-panel who-conditional");
  const list = el("ul");
  for (const [label, detail] of guidance.conditional) {
    const entry = el("li");
    entry.append(el("strong", label), ` · ${detail}`);
    list.append(entry);
  }
  conditional.append(el("h2", "유행 지역과 대상에 따른 권고"), list,
    el("p", "접종 간격과 제품별 세부 조건은 WHO 원문 및 각국 공식 지침에서 확인할 수 있습니다.", "small-note"));
  $("who-guidance").replaceChildren(panel, detailed, conditional);
}

function renderCountrySchedule() {
  const id = $("schedule-country").value;
  const country = state.vaccination.countries.find(row => row.id === id);
  const citation = link(country.source.label, country.source.url);
  $("schedule-source").replaceChildren(document.createTextNode(`${country.version} · `), citation);
  $("schedule-context").textContent = `${country.name} · ${country.scope}`;
  $("country-timeline").replaceChildren(timeline(country.timeline));
  $("schedule-note").textContent = country.note;
}

function chooseVaccinationView(showCountries) {
  $("show-who").setAttribute("aria-pressed", String(!showCountries));
  $("show-countries").setAttribute("aria-pressed", String(showCountries));
  $("who-guidance").hidden = showCountries;
  $("country-schedules").hidden = !showCountries;
}

async function initVaccination() {
  if (state.vaccination || state.loadingVaccines) return;
  state.loadingVaccines = true;
  setStatus("vaccine-status", "예방접종 자료를 불러오는 중입니다.");
  try {
    const [guidance, countriesData] = await Promise.all([
      fetchData("data/vaccination/who-recommendations.json"),
      fetchData("data/vaccination/country-schedules.json"),
    ]);
    const {countries, vaccines, checked} = countriesData;
    renderWho(guidance);
    const select = $("schedule-country");
    for (const country of countries) {
      const option = el("option", country.name);
      option.value = country.id;
      select.append(option);
    }
    select.value = "KOR";
    const headers = ["백신·감염병", ...countries.map(country => country.name)];
    const rows = vaccines.map(([id, name]) => [name, ...countries.map(c => c.comparison[id] ?? "—")]);
    $("matrix-wrap").replaceChildren(buildTable(headers, rows));
    const sources = [guidance.source, ...countries.flatMap(c => [c.source, ...(c.additionalSources ?? [])])];
    for (const source of sources) {
      const item = el("li");
      item.append(link(source.label, source.url));
      $("vaccine-source-list").append(item);
    }
    $("vaccine-source-list").before(el("p", `공식 일정 확인일 ${checked}. 표의 —는 이 화면의 일반 일정에 표시할 항목이 없는 경우입니다.`));
    state.vaccination = countriesData;
    renderCountrySchedule();
    select.addEventListener("change", renderCountrySchedule);
    $("show-who").addEventListener("click", () => chooseVaccinationView(false));
    $("show-countries").addEventListener("click", () => chooseVaccinationView(true));
    setStatus("vaccine-status", "");
    $("vaccine-content").hidden = false;
  } catch (error) {
    console.error(error);
    setStatus("vaccine-status", "예방접종 자료를 불러오지 못했습니다.", initVaccination);
  } finally {
    state.loadingVaccines = false;
  }
}

function switchView() {
  const vaccination = location.hash === "#vaccines";
  $("mortality-view").hidden = vaccination;
  $("vaccines-view").hidden = !vaccination;
  for (const key of ["mortality", "vaccines"]) $("nav-" + key).removeAttribute("aria-current");
  $(vaccination ? "nav-vaccines" : "nav-mortality").setAttribute("aria-current", "page");
  if (vaccination) {
    initVaccination();
  } else {
    drawWorld();
    for (const region of state.regions) renderCountryTrend(region);
  }
}

let resizeTimer;
window.addEventListener("resize", () => {
  clearTimeout(resizeTimer);
  resizeTimer = setTimeout(() => {
    if ($("mortality-view").hidden) return;
    drawWorld();
    for (const region of state.regions) renderCountryTrend(region);
  }, 150);
});
window.addEventListener("hashchange", switchView);
switchView();
initMortality();
