(function () {
  "use strict";

  var STORAGE_PASS_KEY = "fitness_dashboard_passcode";
  var STORAGE_THEME_KEY = "fitness_dashboard_theme";

  var state = {
    encData: null,
    dataset: null,
    passcode: "",
    activeTab: "daily",
    selectedDate: null,
    trendRange: "30d",
    selectedWeekKey: null,
    compareWeekKey: null
  };

  var $ = function (id) { return document.getElementById(id); };

  function esc(str) {
    return String(str === null || str === undefined ? "" : str)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");
  }

  function showToast(msg) {
    var el = $("toast");
    el.textContent = msg;
    el.classList.remove("hidden");
    clearTimeout(showToast._timer);
    showToast._timer = setTimeout(function () {
      el.classList.add("hidden");
    }, 2400);
  }

  function initTheme() {
    var saved = localStorage.getItem(STORAGE_THEME_KEY);
    if (saved === "dark") {
      document.documentElement.setAttribute("data-theme", "dark");
    }
    updateThemeBtn();
  }

  function updateThemeBtn() {
    var isDark = document.documentElement.getAttribute("data-theme") === "dark";
    $("btn-theme").textContent = isDark ? "浅色模式" : "深色模式";
  }

  function toggleTheme() {
    var isDark = document.documentElement.getAttribute("data-theme") === "dark";
    if (isDark) {
      document.documentElement.removeAttribute("data-theme");
      localStorage.setItem(STORAGE_THEME_KEY, "light");
    } else {
      document.documentElement.setAttribute("data-theme", "dark");
      localStorage.setItem(STORAGE_THEME_KEY, "dark");
    }
    updateThemeBtn();
  }

  function extractKeyFromHash() {
    var h = window.location.hash || "";
    var m = h.match(/key=([^&]+)/);
    return m ? decodeURIComponent(m[1]) : "";
  }

  function tryUnlock(passcode, silent) {
    if (!state.encData) return false;
    try {
      var ds = window.FitnessCrypto.decryptPayload(state.encData, passcode);
      state.dataset = ds;
      state.passcode = passcode;
      localStorage.setItem(STORAGE_PASS_KEY, passcode);
      initAfterUnlock();
      return true;
    } catch (err) {
      if (!silent) {
        $("lock-error").textContent = err.message || "口令验证失败";
      }
      return false;
    }
  }

  function initAfterUnlock() {
    var ds = state.dataset;
    $("lock-screen").classList.add("hidden");
    $("app-shell").classList.remove("hidden");

    $("app-title").textContent = ds.title || "每日减脂与训练看板";
    $("app-subtitle").textContent = ds.subtitle || "教练共享 · 每日运动与饮食数据";
    $("sync-badge").textContent = "已同步 " + (ds.syncedAt || "");

    state.selectedDate = ds.defaultDate || (ds.days.length ? ds.days[ds.days.length - 1].date : null);

    // Default weekly pair: latest week with >=3 complete days vs most recent prior week with >=1 complete day
    var weeks = ds.weeks || [];
    var primary = null;
    for (var i = weeks.length - 1; i >= 0; i--) {
      if (weeks[i].completeDays >= 3) {
        primary = weeks[i];
        break;
      }
    }
    if (!primary && weeks.length) primary = weeks[weeks.length - 1];
    state.selectedWeekKey = primary ? primary.weekKey : null;

    var prev = null;
    if (primary) {
      var pIdx = weeks.indexOf(primary);
      for (var j = pIdx - 1; j >= 0; j--) {
        if (weeks[j].completeDays >= 1) {
          prev = weeks[j];
          break;
        }
      }
      if (!prev && pIdx > 0) prev = weeks[pIdx - 1];
    }
    state.compareWeekKey = prev ? prev.weekKey : null;

    renderTopMilestones();
    renderRulesModal();
    renderAllTabs();
  }

  function renderTopMilestones() {
    var s = state.dataset.summary || {};
    var pills = [];
    if (s.latestWeightKg !== null && s.totalWeightLossKg !== null) {
      pills.push('<span class="badge badge-indigo tnum">最新体重 ' + s.latestWeightKg + ' kg (' + (s.totalWeightLossKg > 0 ? "+" : "") + s.totalWeightLossKg + ' kg)</span>');
    }
    if (s.latestWaistCm !== null) {
      pills.push('<span class="badge badge-emerald tnum">腰围 ' + s.latestWaistCm + ' cm</span>');
    }
    if (s.latestSkinfoldMm !== null) {
      pills.push('<span class="badge badge-sky tnum">体脂夹 ' + s.latestSkinfoldMm + ' mm</span>');
    }
    $("top-milestone-pill").innerHTML = pills.join("");
  }

  function renderRulesModal() {
    var rules = state.dataset.rules || [];
    $("rules-list").innerHTML = rules.map(function (r) {
      return "<li>" + esc(r) + "</li>";
    }).join("");
  }

  function statusBadgeHtml(status) {
    if (status === "complete") return '<span class="badge badge-emerald">完整合账</span>';
    if (status === "partial") return '<span class="badge badge-amber">部分录入 / 待同步</span>';
    return '<span class="badge badge-neutral">当日计划 / 待录入</span>';
  }

  function categoryBadgeHtml(cat, dayType) {
    var cls = "badge-neutral";
    if (cat === "double_train") cls = "badge-indigo";
    else if (cat === "train") cls = "badge-sky";
    else if (cat === "flight") cls = "badge-amber";
    return '<span class="badge ' + cls + '">' + esc(dayType || "日常") + '</span>';
  }

  function dotClassForDay(d) {
    if (d.dayCategory === "double_train") return "dot-double";
    if (d.dayCategory === "train") return "dot-train";
    if (d.dayCategory === "flight") return "dot-flight";
    return "dot-rest";
  }

  // -------------------------------------------------------------------------
  // Tab 1: Daily Detail
  // -------------------------------------------------------------------------
  function renderDailyTab() {
    var panel = $("tab-daily");
    var ds = state.dataset;
    var days = ds.days || [];
    if (!days.length) {
      panel.innerHTML = '<div class="card empty-state">暂无记录数据</div>';
      return;
    }

    var idx = days.findIndex(function (d) { return d.date === state.selectedDate; });
    if (idx < 0) idx = days.length - 1;
    var day = days[idx];
    state.selectedDate = day.date;

    // Check newer incomplete days after defaultDate
    var newerIncomplete = days.filter(function (d) {
      return ds.defaultDate && d.date > ds.defaultDate && d.status !== "complete";
    });

    var bannerHtml = "";
    if (newerIncomplete.length > 0 && day.date === ds.defaultDate) {
      var links = newerIncomplete.map(function (nd) {
        return '<button class="chip-btn js-jump-date" data-date="' + esc(nd.date) + '" type="button">' +
          esc(nd.date.slice(5)) + ' (' + (nd.status === "partial" ? "待补录" : "计划中") + ')</button>';
      }).join("");
      bannerHtml = '<div class="notice-banner">' +
        '<div class="notice-text">当前默认展示最新完整合账日 <strong>' + esc(ds.defaultDate) + '</strong>。后续日期记录尚未完全同步：</div>' +
        '<div class="notice-links">' + links + '</div>' +
        '</div>';
    }

    var optionsHtml = days.slice().reverse().map(function (d) {
      var tag = d.status === "partial" ? " [待补录]" : (d.status === "planned" ? " [计划]" : "");
      return '<option value="' + esc(d.date) + '"' + (d.date === day.date ? " selected" : "") + '>' +
        esc(d.date + " " + d.weekday + " · " + (d.dayType || "") + tag) +
        '</option>';
    }).join("");

    var stripHtml = days.map(function (d) {
      var activeCls = d.date === day.date ? " active" : "";
      var statusDot = d.status === "partial" ? '<span class="dot dot-partial" title="待补录"></span>'
        : (d.status === "planned" ? '<span class="dot dot-planned" title="计划"></span>' : "");
      return '<button class="date-pill' + activeCls + '" data-date="' + esc(d.date) + '" type="button">' +
        '<span class="date-pill-md tnum">' + esc(d.date.slice(5)) + '</span>' +
        '<span class="date-pill-wd">' + esc(d.weekday) + '</span>' +
        '<span class="date-pill-dots"><span class="dot ' + dotClassForDay(d) + '"></span>' + statusDot + '</span>' +
        '</button>';
    }).join("");

    var prevDisabled = idx <= 0 ? " disabled" : "";
    var nextDisabled = idx >= days.length - 1 ? " disabled" : "";

    // Hero KPIs
    var weightVal = day.weightKg !== null ? day.weightKg + ' <small style="font-size:14px;font-weight:500">kg</small>' : "未称重";
    var weightSub = day.weightNote || (day.waistCm !== null || day.skinfoldMm !== null
      ? [day.waistCm !== null ? "腰围 " + day.waistCm + "cm" : "", day.skinfoldMm !== null ? "体脂夹 " + day.skinfoldMm + "mm" : ""].filter(Boolean).join(" · ")
      : "空腹晨重");

    var intakeVal = day.actualIntake !== null ? day.actualIntake + ' <small style="font-size:14px;font-weight:500">kcal</small>' : "待录入";
    var intakeSub = day.meals && day.meals.length ? "共 " + day.meals.length + " 餐记录" : "暂无明细";

    var watchVal = day.watchTotalBurn !== null ? day.watchTotalBurn + ' <small style="font-size:14px;font-weight:500">kcal</small>' : "待同步";
    var watchSub = "基础 " + (day.bmrKcal || 1825) + " + 圆环 " + (day.watchRingBurn !== null ? day.watchRingBurn : "—");

    var deficitVal = day.watchDeficit !== null
      ? ((day.watchDeficit >= 0 ? "+" : "") + day.watchDeficit + ' <small style="font-size:14px;font-weight:500">kcal</small>')
      : "待对账";
    var deficitColor = day.watchDeficit === null ? "" : (day.watchDeficit >= 0 ? "color:var(--emerald)" : "color:var(--rose)");
    var deficitSub = "算法赤字 " + (day.algoDeficit !== null ? (day.algoDeficit >= 0 ? "+" : "") + day.algoDeficit + " kcal" : "—");

    // Macro target & attainment bars
    var mp = day.macroPct || { carbs: 0, protein: 0, fat: 0 };
    var mt = day.macroTargets;
    if (!mt) {
      var ratio = (ds.targets && ds.targets.macroRatio) || { carbs: 50, protein: 20, fat: 30 };
      var restK = (ds.targets && ds.targets.restDayKcal) || 1600;
      var isTrain = (day.algoWorkoutBurn || 0) > 0 && day.algoTotalBurn !== null;
      var tKcal = isTrain ? Math.max(0, Math.round(day.algoTotalBurn - 100)) : restK;
      mt = {
        kcal: tKcal,
        mode: isTrain ? "train" : "rest",
        carbsG: Math.round((tKcal * (ratio.carbs / 100)) / 4),
        proteinG: Math.round((tKcal * (ratio.protein / 100)) / 4),
        fatG: Math.round((tKcal * (ratio.fat / 100)) / 9)
      };
    }

    var waterTarget = ds.targets ? ds.targets.waterTargetL : 3.0;
    var fiberTarget = ds.targets ? ds.targets.fiberTargetG : 25;

    function buildTargetRow(label, actual, target, unit, barColor, ruleType) {
      var hasVal = actual !== null && actual !== undefined && target > 0;
      var pct = hasVal ? Math.round((actual / target) * 100) : 0;
      var barPct = Math.min(100, Math.max(0, pct));
      var tagHtml = "";
      if (hasVal) {
        if (ruleType === "floor") {
          var okFloor = pct >= 100;
          tagHtml = '<span class="target-tag ' + (okFloor ? "target-tag-ok" : "target-tag-low") + '">' +
            (okFloor ? "达标 " : "未满 ") + pct + "%</span>";
        } else {
          var clsRange = pct > 110 ? "target-tag-warn" : (pct >= 85 ? "target-tag-ok" : "target-tag-low");
          var lblRange = pct > 110 ? "超标 " : (pct >= 85 ? "达标 " : "未满 ");
          tagHtml = '<span class="target-tag ' + clsRange + '">' + lblRange + pct + "%</span>";
        }
      }
      var valText = actual !== null && actual !== undefined ? actual + unit : "—";
      return '<div class="macro-row">' +
        '<div class="macro-row-head">' +
          '<span>' + label + '</span>' +
          '<span class="macro-val-wrap"><strong>' + valText + '</strong>' + tagHtml + '</span>' +
        '</div>' +
        '<div class="macro-progress-bg"><div class="macro-progress-fill" style="width:' + barPct + "%;background:" + barColor + '"></div></div>' +
      '</div>';
    }

    var targetHeaderSub = (mt.mode === "train" ? "算法目标 " : "休息日目标 ") + mt.kcal + " kcal · 50% / 20% / 30%";

    // Meals
    var mealsHtml = "";
    if (!day.meals || day.meals.length === 0) {
      mealsHtml = '<div class="empty-state">当日暂无分餐食材明细</div>';
    } else {
      mealsHtml = '<div class="meals-stack">' + day.meals.map(function (m) {
        var itemsHtml = m.items.map(function (it) {
          return '<div class="meal-item">' +
            '<div class="meal-item-main">' +
              '<div class="meal-item-title">' +
                '<span>' + esc(it.food) + '</span>' +
                (it.weightG !== null ? '<span class="gram-tag tnum">' + it.weightG + ' g</span>' : '') +
              '</div>' +
              (it.note ? '<div class="meal-item-note">' + esc(it.note) + '</div>' : '') +
            '</div>' +
            '<div class="meal-item-nums tnum">' +
              '<span style="color:var(--sky)">碳水 ' + it.carbsG + 'g</span>' +
              '<span style="color:var(--emerald)">蛋白 ' + it.proteinG + 'g</span>' +
              '<span style="color:var(--amber)">脂肪 ' + it.fatG + 'g</span>' +
              (it.fiberG > 0 ? '<span style="color:var(--violet)">纤维 ' + it.fiberG + 'g</span>' : '') +
              '<span class="meal-kcal">' + it.kcal + ' kcal</span>' +
            '</div>' +
          '</div>';
        }).join("");

        return '<div class="meal-card">' +
          '<div class="meal-head">' +
            '<span class="meal-name">' + esc(m.meal) + '</span>' +
            '<div class="meal-macros tnum">' +
              '<span><strong>' + m.kcal + ' kcal</strong></span>' +
              '<span>碳水 ' + m.carbsG + 'g</span>' +
              '<span>蛋白 ' + m.proteinG + 'g</span>' +
              '<span>脂肪 ' + m.fatG + 'g</span>' +
              (m.fiberG > 0 ? '<span>纤维 ' + m.fiberG + 'g</span>' : '') +
            '</div>' +
          '</div>' +
          '<div class="meal-items">' + itemsHtml + '</div>' +
        '</div>';
      }).join("") + '</div>';
    }

    var milestoneTags = [];
    if (day.waistCm !== null) milestoneTags.push('<span class="badge badge-emerald tnum">空腹腰围 ' + day.waistCm + ' cm</span>');
    if (day.skinfoldMm !== null) milestoneTags.push('<span class="badge badge-indigo tnum">体脂夹 ' + day.skinfoldMm + ' mm</span>');

    panel.innerHTML =
      bannerHtml +
      '<div class="date-controls">' +
        '<div class="date-nav-row">' +
          '<div class="date-switcher">' +
            '<button id="btn-prev-day" class="icon-btn" type="button"' + prevDisabled + ' aria-label="前一天">‹</button>' +
            '<select id="date-select" class="date-select" aria-label="选择日期">' + optionsHtml + '</select>' +
            '<button id="btn-next-day" class="icon-btn" type="button"' + nextDisabled + ' aria-label="后一天">›</button>' +
          '</div>' +
          '<div class="day-badges">' + categoryBadgeHtml(day.dayCategory, day.dayType) + statusBadgeHtml(day.status) + '</div>' +
        '</div>' +
        '<div id="date-strip" class="date-strip">' + stripHtml + '</div>' +
      '</div>' +

      '<div class="kpi-grid">' +
        '<div class="kpi-card">' +
          '<div class="kpi-label"><span>空腹体重</span></div>' +
          '<div class="kpi-value tnum" style="color:var(--indigo)">' + weightVal + '</div>' +
          '<div class="kpi-sub">' + esc(weightSub) + '</div>' +
        '</div>' +
        '<div class="kpi-card">' +
          '<div class="kpi-label"><span>实际总摄入</span></div>' +
          '<div class="kpi-value tnum" style="color:var(--sky)">' + intakeVal + '</div>' +
          '<div class="kpi-sub">' + esc(intakeSub) + '</div>' +
        '</div>' +
        '<div class="kpi-card">' +
          '<div class="kpi-label"><span>手表实测总耗</span></div>' +
          '<div class="kpi-value tnum" style="color:var(--emerald)">' + watchVal + '</div>' +
          '<div class="kpi-sub tnum">' + esc(watchSub) + '</div>' +
        '</div>' +
        '<div class="kpi-card">' +
          '<div class="kpi-label"><span>手表实测赤字</span></div>' +
          '<div class="kpi-value tnum" style="' + deficitColor + '">' + deficitVal + '</div>' +
          '<div class="kpi-sub tnum">' + esc(deficitSub) + '</div>' +
        '</div>' +
      '</div>' +

      '<div class="bento-grid cols-2">' +
        '<div class="card">' +
          '<div class="card-header">' +
            '<h2 class="card-title">双轨能耗与热量平衡</h2>' +
            '<span class="card-sub">手表实测 vs 算法理论</span>' +
          '</div>' +
          '<div id="daily-energy-tracks"></div>' +
        '</div>' +
        '<div class="card">' +
          '<div class="card-header">' +
            '<h2 class="card-title">三大营养素与水纤达标</h2>' +
            '<span class="card-sub tnum">' + targetHeaderSub + '</span>' +
          '</div>' +
          '<div class="macro-layout">' +
            '<div class="donut-col">' +
              '<div id="daily-macro-donut" class="macro-donut-wrap"></div>' +
              '<div class="donut-ratio-caption tnum">实际占比 ' + mp.carbs + '% / ' + mp.protein + '% / ' + mp.fat + '%</div>' +
            '</div>' +
            '<div class="macro-bars tnum">' +
              buildTargetRow("碳水化合物 (目标 " + mt.carbsG + "g)", day.carbsG, mt.carbsG, "g", "var(--sky)", "range") +
              buildTargetRow("蛋白质 (目标 ≥" + mt.proteinG + "g)", day.proteinG, mt.proteinG, "g", "var(--emerald)", "floor") +
              buildTargetRow("脂肪 (目标 " + mt.fatG + "g)", day.fatG, mt.fatG, "g", "var(--amber)", "range") +
              buildTargetRow("膳食纤维 (目标 ≥" + fiberTarget + "g)", day.fiberG, fiberTarget, "g", "var(--violet)", "floor") +
              buildTargetRow("饮水量 (目标 " + waterTarget + "L)", day.waterL, waterTarget, "L", "var(--cyan)", "floor") +
            '</div>' +
          '</div>' +
        '</div>' +
      '</div>' +

      '<div class="card" style="margin-bottom:14px">' +
        '<div class="card-header">' +
          '<h2 class="card-title">运动执行 · 身体指标 · 教练备注</h2>' +
          '<div class="milestone-pills">' + milestoneTags.join("") + '</div>' +
        '</div>' +
        '<div class="feedback-grid">' +
          '<div class="workout-box">' +
            '<div style="font-size:12px;color:var(--text-muted);font-weight:600">运动项目与消耗</div>' +
            '<div style="font-size:14px;font-weight:700">' + esc(day.workout || "无专项运动") + '</div>' +
            '<div class="tnum" style="font-size:12.5px;color:var(--text-secondary)">' +
              '算法运动耗：<strong>' + (day.algoWorkoutBurn !== null ? day.algoWorkoutBurn + " kcal" : "—") + '</strong>' +
              ' · 手表专项：<strong>' + (day.watchWorkoutBurn !== null ? day.watchWorkoutBurn + " kcal" : "—") + '</strong>' +
            '</div>' +
          '</div>' +
          '<div class="note-box">' + esc(day.note || "当日暂无额外身体反馈备注。") + '</div>' +
        '</div>' +
      '</div>' +

      '<div class="card">' +
        '<div class="card-header">' +
          '<h2 class="card-title">三餐与加餐食材明细</h2>' +
          '<span class="card-sub tnum">共 ' + (day.meals ? day.meals.length : 0) + ' 个餐次</span>' +
        '</div>' +
        mealsHtml +
      '</div>';

    window.FitnessCharts.renderEnergyTrackBars($("daily-energy-tracks"), day);
    window.FitnessCharts.renderMacroDonut($("daily-macro-donut"), day, mt);

    // Wire date events
    $("btn-prev-day").addEventListener("click", function () {
      if (idx > 0) { state.selectedDate = days[idx - 1].date; renderDailyTab(); }
    });
    $("btn-next-day").addEventListener("click", function () {
      if (idx < days.length - 1) { state.selectedDate = days[idx + 1].date; renderDailyTab(); }
    });
    $("date-select").addEventListener("change", function (e) {
      state.selectedDate = e.target.value;
      renderDailyTab();
    });
    panel.querySelectorAll(".date-pill, .js-jump-date").forEach(function (btn) {
      btn.addEventListener("click", function () {
        state.selectedDate = btn.getAttribute("data-date");
        renderDailyTab();
      });
    });

    // Scroll active date pill into view smoothly
    var activePill = $("date-strip").querySelector(".date-pill.active");
    if (activePill && activePill.scrollIntoView) {
      activePill.scrollIntoView({ inline: "center", block: "nearest" });
    }
  }

  // -------------------------------------------------------------------------
  // Tab 2: Trends
  // -------------------------------------------------------------------------
  function renderTrendsTab() {
    var panel = $("tab-trends");
    var ds = state.dataset;
    var allDays = ds.days || [];
    var anchor = ds.defaultDate || (allDays.length ? allDays[allDays.length - 1].date : "2026-12-09");

    function shiftIso(iso, deltaDays) {
      var parts = iso.split("-").map(Number);
      var dt = new Date(Date.UTC(parts[0], parts[1] - 1, parts[2] + deltaDays));
      return dt.toISOString().slice(0, 10);
    }

    var sliceDays = allDays;
    if (state.trendRange === "7d") {
      var cut7 = shiftIso(anchor, -6);
      sliceDays = allDays.filter(function (d) { return d.date >= cut7 && d.date <= anchor; });
    } else if (state.trendRange === "30d") {
      var cut30 = shiftIso(anchor, -29);
      sliceDays = allDays.filter(function (d) { return d.date >= cut30 && d.date <= anchor; });
    }

    var stats = (ds.summary && ds.summary.periods && ds.summary.periods[state.trendRange]) || {};
    var sum = ds.summary || {};

    var milestones = allDays.filter(function (d) { return d.waistCm !== null || d.skinfoldMm !== null; });
    var milestoneHtml = milestones.map(function (m) {
      var txt = m.date.slice(5) + " · ";
      var parts = [];
      if (m.weightKg !== null) parts.push("体重 " + m.weightKg + "kg");
      if (m.waistCm !== null) parts.push("腰围 " + m.waistCm + "cm");
      if (m.skinfoldMm !== null) parts.push("体脂夹 " + m.skinfoldMm + "mm");
      return '<span class="badge badge-neutral tnum">' + esc(txt + parts.join(" / ")) + '</span>';
    }).join("");

    panel.innerHTML =
      '<div class="period-bar">' +
        '<div class="pill-group">' +
          '<button class="pill-option' + (state.trendRange === "7d" ? " active" : "") + '" data-range="7d" type="button">近 7 天</button>' +
          '<button class="pill-option' + (state.trendRange === "30d" ? " active" : "") + '" data-range="30d" type="button">近 30 天</button>' +
          '<button class="pill-option' + (state.trendRange === "all" ? " active" : "") + '" data-range="all" type="button">全部周期</button>' +
        '</div>' +
        '<span class="badge badge-emerald tnum">均值统计基于 ' + (stats.completeDays || 0) + ' 个完整合账日（不含未同步日）</span>' +
      '</div>' +

      '<div class="kpi-grid">' +
        '<div class="kpi-card">' +
          '<div class="kpi-label"><span>阶段体重变化</span></div>' +
          '<div class="kpi-value tnum" style="color:var(--indigo)">' + (stats.weightChangeKg !== null && stats.weightChangeKg !== undefined ? (stats.weightChangeKg > 0 ? "+" : "") + stats.weightChangeKg + " kg" : (sum.latestWeightKg ? sum.latestWeightKg + " kg" : "—")) + '</div>' +
          '<div class="kpi-sub tnum">历史最低 ' + (sum.minWeightKg || "—") + ' kg (' + (sum.minWeightDate ? sum.minWeightDate.slice(5) : "—") + ')</div>' +
        '</div>' +
        '<div class="kpi-card">' +
          '<div class="kpi-label"><span>日均实际摄入</span></div>' +
          '<div class="kpi-value tnum" style="color:var(--sky)">' + (stats.avgIntake !== null && stats.avgIntake !== undefined ? stats.avgIntake + " kcal" : "—") + '</div>' +
          '<div class="kpi-sub tnum">日均蛋白 ' + (stats.avgProteinG || "—") + 'g · 碳水 ' + (stats.avgCarbsG || "—") + 'g</div>' +
        '</div>' +
        '<div class="kpi-card">' +
          '<div class="kpi-label"><span>手表日均总耗</span></div>' +
          '<div class="kpi-value tnum" style="color:var(--emerald)">' + (stats.avgWatchBurn !== null && stats.avgWatchBurn !== undefined ? stats.avgWatchBurn + " kcal" : "—") + '</div>' +
          '<div class="kpi-sub tnum">含训练 ' + (stats.trainDays || 0) + ' 天 (双练 ' + (stats.doubleTrainDays || 0) + ' 天)</div>' +
        '</div>' +
        '<div class="kpi-card">' +
          '<div class="kpi-label"><span>日均手表净赤字</span></div>' +
          '<div class="kpi-value tnum" style="color:var(--emerald)">' + (stats.avgWatchDeficit !== null && stats.avgWatchDeficit !== undefined ? "+" + stats.avgWatchDeficit + " kcal" : "—") + '</div>' +
          '<div class="kpi-sub tnum">饮水达标 ' + (stats.waterHitDays || 0) + '/' + (stats.completeDays || 0) + ' 天</div>' +
        '</div>' +
      '</div>' +

      '<div class="card" style="margin-bottom:14px">' +
        '<div class="card-header">' +
          '<h2 class="card-title">空腹体重与围度里程碑走势</h2>' +
          '<div class="chart-legend">' +
            '<span class="legend-item"><span class="legend-swatch" style="background:var(--indigo)"></span>空腹体重 (虚线为未称重执飞跨度)</span>' +
            '<span class="legend-item"><span class="legend-swatch" style="background:var(--emerald)"></span>含腰围/体脂夹节点</span>' +
          '</div>' +
        '</div>' +
        '<div id="chart-weight" class="chart-box"></div>' +
        (milestoneHtml ? '<div class="milestone-pills" style="margin-top:10px">' + milestoneHtml + '</div>' : '') +
      '</div>' +

      '<div class="bento-grid cols-equal">' +
        '<div class="card">' +
          '<div class="card-header">' +
            '<h2 class="card-title">每日消耗 vs 实际摄入</h2>' +
            '<div class="chart-legend">' +
              '<span class="legend-item"><span class="legend-swatch" style="background:var(--emerald)"></span>手表总耗</span>' +
              '<span class="legend-item"><span class="legend-swatch" style="background:var(--sky)"></span>实际摄入</span>' +
            '</div>' +
          '</div>' +
          '<div id="chart-energy" class="chart-box"></div>' +
        '</div>' +
        '<div class="card">' +
          '<div class="card-header">' +
            '<h2 class="card-title">每日手表实测赤字</h2>' +
            '<span class="card-sub">虚线为计划赤字参考 400 kcal</span>' +
          '</div>' +
          '<div id="chart-deficit" class="chart-box"></div>' +
        '</div>' +
      '</div>' +

      '<div class="card">' +
        '<div class="card-header">' +
          '<h2 class="card-title">每日三大营养素供能占比</h2>' +
          '<div class="chart-legend">' +
            '<span class="legend-item"><span class="legend-swatch" style="background:var(--sky)"></span>碳水 (目标50%)</span>' +
            '<span class="legend-item"><span class="legend-swatch" style="background:var(--emerald)"></span>蛋白 (目标20%)</span>' +
            '<span class="legend-item"><span class="legend-swatch" style="background:var(--amber)"></span>脂肪 (目标30%)</span>' +
          '</div>' +
        '</div>' +
        '<div id="chart-macro" class="chart-box"></div>' +
      '</div>';

    window.FitnessCharts.renderWeightTrendChart($("chart-weight"), sliceDays, ds.targets);
    window.FitnessCharts.renderEnergyTrendChart($("chart-energy"), sliceDays);
    window.FitnessCharts.renderDeficitTrendChart($("chart-deficit"), sliceDays, ds.targets ? ds.targets.plannedDeficitCapKcal : 400);
    window.FitnessCharts.renderMacroTrendChart($("chart-macro"), sliceDays);

    panel.querySelectorAll(".pill-option").forEach(function (btn) {
      btn.addEventListener("click", function () {
        state.trendRange = btn.getAttribute("data-range");
        renderTrendsTab();
      });
    });
  }

  // -------------------------------------------------------------------------
  // Tab 3: Weekly Compare
  // -------------------------------------------------------------------------
  function renderWeeklyTab() {
    var panel = $("tab-weekly");
    var weeks = state.dataset.weeks || [];
    if (!weeks.length) {
      panel.innerHTML = '<div class="card empty-state">暂无周报数据</div>';
      return;
    }

    var cur = weeks.find(function (w) { return w.weekKey === state.selectedWeekKey; }) || weeks[weeks.length - 1];
    var prev = weeks.find(function (w) { return w.weekKey === state.compareWeekKey; }) || null;

    function buildWeekOpts(selectedKey, allowNone) {
      var opts = allowNone ? '<option value="">不对比</option>' : "";
      opts += weeks.slice().reverse().map(function (w) {
        return '<option value="' + esc(w.weekKey) + '"' + (w.weekKey === selectedKey ? " selected" : "") + '>' +
          esc(w.weekKey + " (" + w.label + " · 完整" + w.completeDays + "天)") +
          '</option>';
      }).join("");
      return opts;
    }

    function fmtDelta(a, b, unit, lowerIsBetter) {
      if (a === null || a === undefined || !prev || b === null || b === undefined) {
        return '<span class="card-sub">无对比基准</span>';
      }
      var diff = Math.round((a - b) * 100) / 100;
      var sign = diff > 0 ? "+" : "";
      var good = lowerIsBetter ? diff <= 0 : diff >= 0;
      var color = diff === 0 ? "var(--text-muted)" : (good ? "var(--emerald)" : "var(--amber)");
      return '<span class="tnum" style="color:' + color + ';font-weight:600">较对比周 ' + sign + diff + unit + '</span>';
    }

    var rowsHtml = weeks.slice().reverse().map(function (w) {
      var highlight = w.weekKey === cur.weekKey ? ' style="background:var(--indigo-soft)"' : "";
      return '<tr' + highlight + '>' +
        '<td><strong>' + esc(w.weekKey) + '</strong><br><span class="card-sub tnum">' + esc(w.label) + '</span></td>' +
        '<td class="tnum">' + w.completeDays + ' / ' + w.totalDays + '</td>' +
        '<td class="tnum">' + (w.avgWeightKg !== null ? w.avgWeightKg + " kg" : "—") + '</td>' +
        '<td class="tnum">' + (w.avgIntake !== null ? w.avgIntake + " kcal" : "—") + '</td>' +
        '<td class="tnum">' + (w.avgWatchBurn !== null ? w.avgWatchBurn + " kcal" : "—") + '</td>' +
        '<td class="tnum" style="color:var(--emerald);font-weight:600">' + (w.avgWatchDeficit !== null ? "+" + w.avgWatchDeficit : "—") + '</td>' +
        '<td class="tnum">' + (w.avgProteinG !== null ? w.avgProteinG + " g" : "—") + '</td>' +
        '<td class="tnum">' + w.trainDays + ' 天 (双练' + w.doubleTrainDays + ')</td>' +
        '<td class="tnum">' + w.waterHitDays + ' / ' + w.completeDays + '</td>' +
      '</tr>';
    }).join("");

    panel.innerHTML =
      '<div class="card" style="margin-bottom:14px">' +
        '<div class="week-picker-bar">' +
          '<label style="font-size:13px;font-weight:600">当前查看周：</label>' +
          '<select id="week-cur-select" class="date-select">' + buildWeekOpts(cur.weekKey, false) + '</select>' +
          '<label style="font-size:13px;font-weight:600;margin-left:6px">对比周：</label>' +
          '<select id="week-prev-select" class="date-select">' + buildWeekOpts(prev ? prev.weekKey : "", true) + '</select>' +
        '</div>' +
        '<div class="kpi-grid" style="margin-bottom:0">' +
          '<div class="kpi-card">' +
            '<div class="kpi-label"><span>周均空腹体重</span></div>' +
            '<div class="kpi-value tnum" style="color:var(--indigo)">' + (cur.avgWeightKg !== null ? cur.avgWeightKg + " kg" : "—") + '</div>' +
            '<div class="kpi-sub">' + fmtDelta(cur.avgWeightKg, prev ? prev.avgWeightKg : null, " kg", true) + '</div>' +
          '</div>' +
          '<div class="kpi-card">' +
            '<div class="kpi-label"><span>日均热量摄入</span></div>' +
            '<div class="kpi-value tnum" style="color:var(--sky)">' + (cur.avgIntake !== null ? cur.avgIntake + " kcal" : "—") + '</div>' +
            '<div class="kpi-sub">' + fmtDelta(cur.avgIntake, prev ? prev.avgIntake : null, " kcal", true) + '</div>' +
          '</div>' +
          '<div class="kpi-card">' +
            '<div class="kpi-label"><span>手表日均赤字</span></div>' +
            '<div class="kpi-value tnum" style="color:var(--emerald)">' + (cur.avgWatchDeficit !== null ? "+" + cur.avgWatchDeficit + " kcal" : "—") + '</div>' +
            '<div class="kpi-sub">' + fmtDelta(cur.avgWatchDeficit, prev ? prev.avgWatchDeficit : null, " kcal", false) + '</div>' +
          '</div>' +
          '<div class="kpi-card">' +
            '<div class="kpi-label"><span>日均蛋白质 & 训练</span></div>' +
            '<div class="kpi-value tnum" style="color:var(--emerald)">' + (cur.avgProteinG !== null ? cur.avgProteinG + " g" : "—") + '</div>' +
            '<div class="kpi-sub tnum">训练 ' + cur.trainDays + ' 天 · 饮水达标 ' + cur.waterHitDays + '/' + cur.completeDays + '</div>' +
          '</div>' +
        '</div>' +
      '</div>' +

      '<div class="card" style="margin-bottom:14px">' +
        '<div class="card-header">' +
          '<h2 class="card-title">周度核心指标直观对比</h2>' +
          '<div class="chart-legend">' +
            '<span class="legend-item"><span class="legend-swatch" style="background:var(--indigo)"></span>' + esc(cur.weekKey) + '</span>' +
            (prev ? '<span class="legend-item"><span class="legend-swatch" style="background:var(--border-strong)"></span>' + esc(prev.weekKey) + '</span>' : '') +
          '</div>' +
        '</div>' +
        '<div id="chart-weekly-compare" class="chart-box"></div>' +
      '</div>' +

      '<div class="card">' +
        '<div class="card-header">' +
          '<h2 class="card-title">全周期各周数据明细</h2>' +
          '<span class="card-sub">按自然周 (周一至周日) 汇总完整合账日</span>' +
        '</div>' +
        '<div class="table-scroll">' +
          '<table class="data-table">' +
            '<thead><tr>' +
              '<th>周次</th><th>完整天数</th><th>周均体重</th><th>日均摄入</th><th>手表日均耗</th><th>日均净赤字</th><th>日均蛋白</th><th>训练频次</th><th>饮水 ≥3L</th>' +
            '</tr></thead>' +
            '<tbody>' + rowsHtml + '</tbody>' +
          '</table>' +
        '</div>' +
      '</div>';

    window.FitnessCharts.renderWeeklyCompareChart($("chart-weekly-compare"), cur, prev);

    $("week-cur-select").addEventListener("change", function (e) {
      state.selectedWeekKey = e.target.value;
      renderWeeklyTab();
    });
    $("week-prev-select").addEventListener("change", function (e) {
      state.compareWeekKey = e.target.value || null;
      renderWeeklyTab();
    });
  }

  function renderAllTabs() {
    renderDailyTab();
    renderTrendsTab();
    renderWeeklyTab();
  }

  function switchTab(tabName) {
    state.activeTab = tabName;
    document.querySelectorAll(".seg-tab").forEach(function (b) {
      var isAct = b.getAttribute("data-tab") === tabName;
      b.classList.toggle("active", isAct);
      b.setAttribute("aria-selected", isAct ? "true" : "false");
    });
    $("tab-daily").classList.toggle("hidden", tabName !== "daily");
    $("tab-trends").classList.toggle("hidden", tabName !== "trends");
    $("tab-weekly").classList.toggle("hidden", tabName !== "weekly");
  }

  function copyCoachLink() {
    var base = window.location.origin + window.location.pathname;
    var url = base + "#key=" + encodeURIComponent(state.passcode);
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(url).then(function () {
        showToast("已复制教练免密分享链接");
      }, function () {
        prompt("请复制下方教练免密链接：", url);
      });
    } else {
      prompt("请复制下方教练免密链接：", url);
    }
  }

  function openPosterModal() {
    var ds = state.dataset;
    var day = ds.days.find(function (d) { return d.date === state.selectedDate; }) || ds.days[ds.days.length - 1];
    if (!day) return;
    var dataUrl = window.FitnessPoster.generateDailyPosterDataUrl(day, ds);
    $("poster-preview-img").src = dataUrl;
    var dl = $("download-poster-link");
    dl.href = dataUrl;
    dl.download = "fitness-report-" + day.date + ".png";
    $("poster-modal").classList.remove("hidden");
  }

  function boot() {
    initTheme();

    document.querySelectorAll(".seg-tab").forEach(function (btn) {
      btn.addEventListener("click", function () {
        switchTab(btn.getAttribute("data-tab"));
      });
    });

    $("btn-theme").addEventListener("click", toggleTheme);
    $("btn-copy-link").addEventListener("click", copyCoachLink);
    $("btn-export-poster").addEventListener("click", openPosterModal);
    $("btn-rules").addEventListener("click", function () {
      $("rules-modal").classList.remove("hidden");
    });
    $("close-rules-modal").addEventListener("click", function () {
      $("rules-modal").classList.add("hidden");
    });
    $("close-poster-modal").addEventListener("click", function () {
      $("poster-modal").classList.add("hidden");
    });
    $("rules-modal").addEventListener("click", function (e) {
      if (e.target === $("rules-modal")) $("rules-modal").classList.add("hidden");
    });
    $("poster-modal").addEventListener("click", function (e) {
      if (e.target === $("poster-modal")) $("poster-modal").classList.add("hidden");
    });

    $("lock-form").addEventListener("submit", function (e) {
      e.preventDefault();
      var code = $("passcode-input").value.trim();
      if (!code) return;
      tryUnlock(code, false);
    });

    fetch("data.enc.json?t=" + Date.now(), { cache: "no-store" })
      .then(function (r) {
        if (!r.ok) throw new Error("无法加载数据文件 (" + r.status + ")");
        return r.json();
      })
      .then(function (enc) {
        state.encData = enc;
        var meta = enc.meta || {};
        $("lock-title").textContent = meta.title || "每日减脂与训练看板";
        $("lock-meta").textContent = "最近同步：" + (meta.syncedAt || "—") + " · 共 " + (meta.totalDays || 0) + " 天记录";

        var hashKey = extractKeyFromHash();
        if (hashKey && tryUnlock(hashKey, true)) return;

        var savedKey = localStorage.getItem(STORAGE_PASS_KEY);
        if (savedKey && tryUnlock(savedKey, true)) return;
      })
      .catch(function (err) {
        $("lock-meta").textContent = err.message || "加载失败，请稍后刷新重试";
      });
  }

  document.addEventListener("DOMContentLoaded", boot);
})();
