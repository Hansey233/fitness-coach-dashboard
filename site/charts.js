/**
 * Zero-dependency responsive inline SVG charts with interactive hover/touch tooltips.
 */
(function (global) {
  "use strict";

  var SVG_NS = "http://www.w3.org/2000/svg";

  function el(tag, attrs, text) {
    var node = document.createElementNS(SVG_NS, tag);
    if (attrs) {
      for (var k in attrs) {
        if (Object.prototype.hasOwnProperty.call(attrs, k) && attrs[k] !== undefined && attrs[k] !== null) {
          node.setAttribute(k, String(attrs[k]));
        }
      }
    }
    if (text !== undefined && text !== null) {
      node.textContent = String(text);
    }
    return node;
  }

  function clearAndCreateTooltip(container) {
    container.innerHTML = "";
    var tip = document.createElement("div");
    tip.className = "chart-tooltip hidden";
    container.appendChild(tip);
    return tip;
  }

  function showTooltip(container, tip, clientX, clientY, html) {
    tip.innerHTML = html;
    tip.classList.remove("hidden");
    var rect = container.getBoundingClientRect();
    var x = clientX - rect.left + 12;
    var y = clientY - rect.top - 12;
    if (x + 190 > rect.width) x = Math.max(8, rect.width - 196);
    if (y < 4) y = 8;
    tip.style.left = x + "px";
    tip.style.top = y + "px";
  }

  function hideTooltip(tip) {
    tip.classList.add("hidden");
  }

  function fmtShortDate(iso) {
    return iso ? iso.slice(5).replace("-", "/") : "";
  }

  // 1. Macro Donut (Day detail)
  function renderMacroDonut(container, day, macroTargets) {
    container.innerHTML = "";
    var cG = day.carbsG || 0;
    var pG = day.proteinG || 0;
    var fG = day.fatG || 0;
    var cCal = cG * 4;
    var pCal = pG * 4;
    var fCal = fG * 9;
    var totalCal = cCal + pCal + fCal;

    var size = 156;
    var cx = size / 2;
    var cy = size / 2;
    var r = 58;
    var strokeW = 18;
    var circ = 2 * Math.PI * r;

    var svg = el("svg", { viewBox: "0 0 " + size + " " + size, width: size, height: size });
    svg.appendChild(el("circle", {
      cx: cx, cy: cy, r: r,
      fill: "none",
      stroke: "var(--surface-subtle)",
      "stroke-width": strokeW
    }));

    if (totalCal > 0) {
      var segs = [
        { val: cCal, color: "var(--sky)" },
        { val: pCal, color: "var(--emerald)" },
        { val: fCal, color: "var(--amber)" }
      ];
      var offset = 0;
      for (var i = 0; i < segs.length; i++) {
        var frac = segs[i].val / totalCal;
        var dash = frac * circ;
        if (dash <= 0) continue;
        svg.appendChild(el("circle", {
          cx: cx, cy: cy, r: r,
          fill: "none",
          stroke: segs[i].color,
          "stroke-width": strokeW,
          "stroke-dasharray": dash + " " + (circ - dash),
          "stroke-dashoffset": -offset,
          transform: "rotate(-90 " + cx + " " + cy + ")"
        }));
        offset += dash;
      }
    }

    var centerTop = el("text", {
      x: cx, y: cy - 3,
      "text-anchor": "middle",
      fill: "var(--text)",
      "font-size": "20",
      "font-weight": "700",
      class: "tnum"
    }, day.actualIntake !== null ? day.actualIntake : "—");
    var subLabel = (macroTargets && macroTargets.kcal) ? ("目标 " + macroTargets.kcal) : "kcal 摄入";
    var centerSub = el("text", {
      x: cx, y: cy + 16,
      "text-anchor": "middle",
      fill: "var(--text-muted)",
      "font-size": "11",
      class: "tnum"
    }, subLabel);
    svg.appendChild(centerTop);
    svg.appendChild(centerSub);
    container.appendChild(svg);
  }

  // 2. Dual-track Energy Comparison Bars (Day detail)
  function renderEnergyTrackBars(container, day) {
    var bmr = day.bmrKcal || 1825;
    var watchTotal = day.watchTotalBurn;
    var watchRing = day.watchRingBurn !== null ? day.watchRingBurn : (watchTotal !== null ? Math.max(0, watchTotal - bmr) : 0);
    var algoTotal = day.algoTotalBurn;
    var algoWork = day.algoWorkoutBurn || 0;
    var intake = day.actualIntake;

    var maxVal = Math.max(watchTotal || 0, algoTotal || 0, intake || 0, 2600);
    function pct(v) {
      if (v === null || v === undefined || maxVal <= 0) return 0;
      return Math.min(100, Math.max(0, (v / maxVal) * 100));
    }

    function fmtK(v) {
      return v !== null && v !== undefined ? v + " kcal" : "待录入";
    }

    function deficitBadge(val) {
      if (val === null || val === undefined) return '<span class="badge badge-neutral">待对账</span>';
      if (val >= 0) return '<span class="badge badge-emerald tnum">赤字 +' + val + ' kcal</span>';
      return '<span class="badge badge-rose tnum">盈余 ' + val + ' kcal</span>';
    }

    var html = '<div class="track-list">';

    // Track 1: Watch
    var wBmrPct = watchTotal !== null ? pct(Math.min(bmr, watchTotal)) : 0;
    var wRingPct = watchTotal !== null ? pct(Math.max(0, watchTotal - bmr)) : 0;
    html += '<div class="track-row">' +
      '<div class="track-meta">' +
      '<span><strong>手表实测总耗</strong> <span class="card-sub">(基础代谢 ' + bmr + ' + 活动圆环 ' + (day.watchRingBurn !== null ? day.watchRingBurn : '—') + ')</span></span>' +
      '<strong class="tnum">' + fmtK(watchTotal) + '</strong>' +
      '</div>' +
      '<div class="track-bar-bg">' +
      '<div class="track-seg" style="width:' + wBmrPct + '%;background:var(--border-strong)"></div>' +
      '<div class="track-seg" style="width:' + wRingPct + '%;background:var(--emerald)"></div>' +
      '</div>' +
      '</div>';

    // Track 2: Algo
    var aBmrPct = algoTotal !== null ? pct(Math.min(bmr, algoTotal)) : 0;
    var aWorkPct = algoTotal !== null ? pct(algoWork) : 0;
    html += '<div class="track-row">' +
      '<div class="track-meta">' +
      '<span><strong>算法理论总耗</strong> <span class="card-sub">(基础代谢 ' + bmr + ' + 专项运动 ' + algoWork + ')</span></span>' +
      '<strong class="tnum">' + fmtK(algoTotal) + '</strong>' +
      '</div>' +
      '<div class="track-bar-bg">' +
      '<div class="track-seg" style="width:' + aBmrPct + '%;background:var(--border-strong)"></div>' +
      '<div class="track-seg" style="width:' + aWorkPct + '%;background:var(--indigo)"></div>' +
      '</div>' +
      '</div>';

    // Track 3: Intake
    html += '<div class="track-row">' +
      '<div class="track-meta">' +
      '<span><strong>实际总摄入</strong> <span class="card-sub">' + (day.status === "partial" ? "(当日记录未全)" : "") + '</span></span>' +
      '<strong class="tnum">' + fmtK(intake) + '</strong>' +
      '</div>' +
      '<div class="track-bar-bg">' +
      '<div class="track-seg" style="width:' + pct(intake) + '%;background:var(--sky)"></div>' +
      '</div>' +
      '</div>';

    html += '</div>';

    html += '<div class="deficit-strip">' +
      '<div class="deficit-box"><div class="deficit-box-label">手表实测净赤字</div><div class="deficit-box-val">' + deficitBadge(day.watchDeficit) + '</div></div>' +
      '<div class="deficit-box"><div class="deficit-box-label">算法理论净赤字</div><div class="deficit-box-val">' + deficitBadge(day.algoDeficit) + '</div></div>' +
      '</div>';

    container.innerHTML = html;
  }

  // 3. Weight & Milestone Trend Chart
  function renderWeightTrendChart(container, days, targets) {
    var tip = clearAndCreateTooltip(container);
    var weighed = [];
    for (var i = 0; i < days.length; i++) {
      if (days[i].weightKg !== null) weighed.push({ idx: i, day: days[i] });
    }
    if (weighed.length === 0) {
      container.innerHTML = '<div class="empty-state">所选周期内暂无体重记录</div>';
      return;
    }

    var W = 680, H = 240;
    var pad = { top: 20, right: 20, bottom: 32, left: 46 };
    var pw = W - pad.left - pad.right;
    var ph = H - pad.top - pad.bottom;

    var vals = weighed.map(function (w) { return w.day.weightKg; });
    if (targets && targets.initialWeightKg) vals.push(targets.initialWeightKg);
    var minV = Math.floor((Math.min.apply(null, vals) - 0.8) * 2) / 2;
    var maxV = Math.ceil((Math.max.apply(null, vals) + 0.5) * 2) / 2;
    if (maxV - minV < 2) { maxV = minV + 2; }

    function xPos(dayIdx) {
      if (days.length <= 1) return pad.left + pw / 2;
      return pad.left + (dayIdx / (days.length - 1)) * pw;
    }
    function yPos(val) {
      return pad.top + ((maxV - val) / (maxV - minV)) * ph;
    }

    var svg = el("svg", { viewBox: "0 0 " + W + " " + H });

    // Horizontal grid & Y labels
    var steps = 4;
    for (var s = 0; s <= steps; s++) {
      var v = minV + ((maxV - minV) * s) / steps;
      var y = yPos(v);
      svg.appendChild(el("line", {
        x1: pad.left, y1: y, x2: W - pad.right, y2: y,
        stroke: "var(--border)", "stroke-dasharray": s === 0 ? undefined : "3 3"
      }));
      svg.appendChild(el("text", {
        x: pad.left - 8, y: y + 4,
        "text-anchor": "end", fill: "var(--text-muted)", "font-size": "11"
      }, v.toFixed(1)));
    }

    // Initial target weight reference (80kg)
    if (targets && targets.initialWeightKg) {
      var iy = yPos(targets.initialWeightKg);
      svg.appendChild(el("line", {
        x1: pad.left, y1: iy, x2: W - pad.right, y2: iy,
        stroke: "var(--amber)", "stroke-width": "1.2", "stroke-dasharray": "5 4", opacity: "0.8"
      }));
      svg.appendChild(el("text", {
        x: W - pad.right - 4, y: iy - 5,
        "text-anchor": "end", fill: "var(--amber)", "font-size": "10", "font-weight": "600"
      }, "初始参考 " + targets.initialWeightKg + "kg"));
    }

    // Dashed connector across unweighed gaps, solid line for adjacent weighed days
    for (var k = 0; k < weighed.length - 1; k++) {
      var a = weighed[k], b = weighed[k + 1];
      var isGap = (b.idx - a.idx) > 1;
      svg.appendChild(el("line", {
        x1: xPos(a.idx), y1: yPos(a.day.weightKg),
        x2: xPos(b.idx), y2: yPos(b.day.weightKg),
        stroke: "var(--indigo)",
        "stroke-width": isGap ? "1.6" : "2.5",
        "stroke-dasharray": isGap ? "4 4" : undefined,
        opacity: isGap ? "0.6" : "1"
      }));
    }

    // Find lowest weight in slice
    var minDay = weighed.reduce(function (best, cur) {
      return cur.day.weightKg < best.day.weightKg ? cur : best;
    }, weighed[0]);

    // X-axis labels (up to 6 evenly spaced)
    var xStep = Math.max(1, Math.ceil(days.length / 6));
    for (var xi = 0; xi < days.length; xi += xStep) {
      svg.appendChild(el("text", {
        x: xPos(xi), y: H - 8,
        "text-anchor": "middle", fill: "var(--text-muted)", "font-size": "11"
      }, fmtShortDate(days[xi].date)));
    }

    // Points & milestone rings
    weighed.forEach(function (w) {
      var cx = xPos(w.idx);
      var cy = yPos(w.day.weightKg);
      var isMin = w.day.date === minDay.day.date;
      var hasMilestone = w.day.waistCm !== null || w.day.skinfoldMm !== null;

      if (hasMilestone) {
        svg.appendChild(el("circle", {
          cx: cx, cy: cy, r: 8,
          fill: "var(--emerald-soft)", stroke: "var(--emerald)", "stroke-width": "1.5"
        }));
      }

      var pt = el("circle", {
        cx: cx, cy: cy, r: isMin ? 5.5 : 4,
        fill: isMin ? "var(--emerald)" : "var(--indigo)",
        stroke: "var(--surface)", "stroke-width": "1.8",
        style: "cursor:pointer"
      });

      var tipHtml = "<strong>" + w.day.date + " (" + w.day.weekday + ")</strong><br>" +
        "空腹体重：<b>" + w.day.weightKg + " kg</b>" +
        (w.day.waistCm !== null ? "<br>腰围：" + w.day.waistCm + " cm" : "") +
        (w.day.skinfoldMm !== null ? "<br>体脂夹：" + w.day.skinfoldMm + " mm" : "");

      pt.addEventListener("mouseenter", function (e) { showTooltip(container, tip, e.clientX, e.clientY, tipHtml); });
      pt.addEventListener("mouseleave", function () { hideTooltip(tip); });
      pt.addEventListener("click", function (e) { showTooltip(container, tip, e.clientX, e.clientY, tipHtml); });
      svg.appendChild(pt);

      if (isMin) {
        var anchor = cx > W - 90 ? "end" : (cx < pad.left + 70 ? "start" : "middle");
        svg.appendChild(el("text", {
          x: cx, y: cy + 18,
          "text-anchor": anchor, fill: "var(--emerald)", "font-size": "11", "font-weight": "700"
        }, "最低 " + w.day.weightKg + "kg"));
      }
    });

    container.appendChild(svg);
  }

  // 4. Intake vs Watch Burn Grouped Bars
  function renderEnergyTrendChart(container, days) {
    var tip = clearAndCreateTooltip(container);
    var active = days.filter(function (d) { return d.actualIntake !== null || d.watchTotalBurn !== null; });
    if (active.length === 0) {
      container.innerHTML = '<div class="empty-state">暂无能耗与摄入记录</div>';
      return;
    }

    var W = 680, H = 235;
    var pad = { top: 18, right: 16, bottom: 32, left: 48 };
    var pw = W - pad.left - pad.right;
    var ph = H - pad.top - pad.bottom;

    var maxV = 0;
    days.forEach(function (d) {
      if ((d.watchTotalBurn || 0) > maxV) maxV = d.watchTotalBurn;
      if ((d.actualIntake || 0) > maxV) maxV = d.actualIntake;
    });
    maxV = Math.max(3000, Math.ceil(maxV / 500) * 500);

    function yPos(v) { return pad.top + ph - (v / maxV) * ph; }
    var slotW = pw / Math.max(1, days.length);
    var barW = Math.max(3, Math.min(14, slotW * 0.34));

    var svg = el("svg", { viewBox: "0 0 " + W + " " + H });
    for (var g = 0; g <= 4; g++) {
      var val = Math.round((maxV * g) / 4);
      var y = yPos(val);
      svg.appendChild(el("line", {
        x1: pad.left, y1: y, x2: W - pad.right, y2: y,
        stroke: "var(--border)", "stroke-dasharray": g === 0 ? undefined : "3 3"
      }));
      svg.appendChild(el("text", {
        x: pad.left - 6, y: y + 4,
        "text-anchor": "end", fill: "var(--text-muted)", "font-size": "10.5"
      }, val));
    }

    var xStep = Math.max(1, Math.ceil(days.length / 7));
    days.forEach(function (d, idx) {
      var cx = pad.left + (idx + 0.5) * slotW;
      var muted = d.status !== "complete";

      if (d.watchTotalBurn !== null) {
        var bh = (d.watchTotalBurn / maxV) * ph;
        svg.appendChild(el("rect", {
          x: cx - barW - 1, y: yPos(d.watchTotalBurn),
          width: barW, height: bh, rx: 2,
          fill: "var(--emerald)", opacity: muted ? "0.35" : "0.88"
        }));
      }
      if (d.actualIntake !== null) {
        var ih = (d.actualIntake / maxV) * ph;
        svg.appendChild(el("rect", {
          x: cx + 1, y: yPos(d.actualIntake),
          width: barW, height: ih, rx: 2,
          fill: "var(--sky)", opacity: muted ? "0.35" : "0.9"
        }));
      }

      if (idx % xStep === 0) {
        svg.appendChild(el("text", {
          x: cx, y: H - 8,
          "text-anchor": "middle", fill: "var(--text-muted)", "font-size": "10.5"
        }, fmtShortDate(d.date)));
      }

      // Invisible hover target
      var hit = el("rect", {
        x: pad.left + idx * slotW, y: pad.top, width: slotW, height: ph,
        fill: "transparent", style: "cursor:pointer"
      });
      var tipHtml = "<strong>" + d.date + " (" + d.weekday + ")</strong>" +
        (d.status !== "complete" ? " <span style='color:var(--amber)'>[待补全]</span>" : "") +
        "<br>手表总耗：<b>" + (d.watchTotalBurn !== null ? d.watchTotalBurn + " kcal" : "—") + "</b>" +
        "<br>实际摄入：<b>" + (d.actualIntake !== null ? d.actualIntake + " kcal" : "—") + "</b>" +
        "<br>手表赤字：<b>" + (d.watchDeficit !== null ? d.watchDeficit + " kcal" : "—") + "</b>";
      hit.addEventListener("mouseenter", function (e) { showTooltip(container, tip, e.clientX, e.clientY, tipHtml); });
      hit.addEventListener("mouseleave", function () { hideTooltip(tip); });
      hit.addEventListener("click", function (e) { showTooltip(container, tip, e.clientX, e.clientY, tipHtml); });
      svg.appendChild(hit);
    });

    container.appendChild(svg);
  }

  // 5. Daily Watch Deficit Chart
  function renderDeficitTrendChart(container, days, capKcal) {
    var tip = clearAndCreateTooltip(container);
    var W = 680, H = 225;
    var pad = { top: 18, right: 16, bottom: 32, left: 48 };
    var pw = W - pad.left - pad.right;
    var ph = H - pad.top - pad.bottom;

    var vals = days.map(function (d) { return d.watchDeficit; }).filter(function (v) { return v !== null; });
    if (vals.length === 0) {
      container.innerHTML = '<div class="empty-state">暂无手表赤字数据</div>';
      return;
    }

    var minV = Math.min(0, Math.floor(Math.min.apply(null, vals) / 200) * 200);
    var maxV = Math.max(600, Math.ceil(Math.max.apply(null, vals) / 200) * 200);
    function yPos(v) {
      return pad.top + ((maxV - v) / (maxV - minV)) * ph;
    }
    var zeroY = yPos(0);
    var slotW = pw / Math.max(1, days.length);
    var barW = Math.max(4, Math.min(20, slotW * 0.56));

    var svg = el("svg", { viewBox: "0 0 " + W + " " + H });
    var ticks = [minV, 0, Math.round(maxV / 2), maxV];
    ticks.forEach(function (tv) {
      var y = yPos(tv);
      svg.appendChild(el("line", {
        x1: pad.left, y1: y, x2: W - pad.right, y2: y,
        stroke: tv === 0 ? "var(--border-strong)" : "var(--border)",
        "stroke-dasharray": tv === 0 ? undefined : "3 3"
      }));
      svg.appendChild(el("text", {
        x: pad.left - 6, y: y + 4,
        "text-anchor": "end", fill: "var(--text-muted)", "font-size": "10.5"
      }, tv));
    });

    if (capKcal) {
      var cy = yPos(capKcal);
      svg.appendChild(el("line", {
        x1: pad.left, y1: cy, x2: W - pad.right, y2: cy,
        stroke: "var(--amber)", "stroke-dasharray": "5 4", "stroke-width": "1.2"
      }));
      svg.appendChild(el("text", {
        x: W - pad.right - 4, y: cy - 4,
        "text-anchor": "end", fill: "var(--amber)", "font-size": "10", "font-weight": "600"
      }, "计划赤字线 " + capKcal));
    }

    var xStep = Math.max(1, Math.ceil(days.length / 7));
    days.forEach(function (d, idx) {
      var cx = pad.left + (idx + 0.5) * slotW;
      if (d.watchDeficit !== null) {
        var val = d.watchDeficit;
        var yTop = val >= 0 ? yPos(val) : zeroY;
        var bh = Math.max(2, Math.abs(yPos(val) - zeroY));
        svg.appendChild(el("rect", {
          x: cx - barW / 2, y: yTop, width: barW, height: bh, rx: 3,
          fill: val >= 0 ? "var(--emerald)" : "var(--rose)",
          opacity: d.status !== "complete" ? "0.35" : "0.88"
        }));
      }
      if (idx % xStep === 0) {
        svg.appendChild(el("text", {
          x: cx, y: H - 8,
          "text-anchor": "middle", fill: "var(--text-muted)", "font-size": "10.5"
        }, fmtShortDate(d.date)));
      }
      var hit = el("rect", {
        x: pad.left + idx * slotW, y: pad.top, width: slotW, height: ph,
        fill: "transparent", style: "cursor:pointer"
      });
      var tipHtml = "<strong>" + d.date + "</strong><br>手表实测赤字：<b>" +
        (d.watchDeficit !== null ? d.watchDeficit + " kcal" : "—") + "</b>" +
        "<br>算法理论赤字：<b>" + (d.algoDeficit !== null ? d.algoDeficit + " kcal" : "—") + "</b>";
      hit.addEventListener("mouseenter", function (e) { showTooltip(container, tip, e.clientX, e.clientY, tipHtml); });
      hit.addEventListener("mouseleave", function () { hideTooltip(tip); });
      hit.addEventListener("click", function (e) { showTooltip(container, tip, e.clientX, e.clientY, tipHtml); });
      svg.appendChild(hit);
    });

    container.appendChild(svg);
  }

  // 6. Macro 100% Stacked Distribution Chart
  function renderMacroTrendChart(container, days) {
    var tip = clearAndCreateTooltip(container);
    var W = 680, H = 220;
    var pad = { top: 20, right: 16, bottom: 32, left: 42 };
    var pw = W - pad.left - pad.right;
    var ph = H - pad.top - pad.bottom;
    var slotW = pw / Math.max(1, days.length);
    var barW = Math.max(4, Math.min(20, slotW * 0.56));

    var svg = el("svg", { viewBox: "0 0 " + W + " " + H });
    [0, 25, 50, 75, 100].forEach(function (pctVal) {
      var y = pad.top + ph - (pctVal / 100) * ph;
      svg.appendChild(el("line", {
        x1: pad.left, y1: y, x2: W - pad.right, y2: y,
        stroke: "var(--border)", "stroke-dasharray": pctVal === 0 ? undefined : "3 3"
      }));
      svg.appendChild(el("text", {
        x: pad.left - 6, y: y + 4,
        "text-anchor": "end", fill: "var(--text-muted)", "font-size": "10.5"
      }, pctVal + "%"));
    });

    var xStep = Math.max(1, Math.ceil(days.length / 7));
    days.forEach(function (d, idx) {
      var cx = pad.left + (idx + 0.5) * slotW;
      var mp = d.macroPct || { carbs: 0, protein: 0, fat: 0 };
      var totalPct = mp.carbs + mp.protein + mp.fat;
      if (totalPct > 0) {
        var cH = (mp.carbs / 100) * ph;
        var pH = (mp.protein / 100) * ph;
        var fH = (mp.fat / 100) * ph;
        var yC = pad.top + ph - cH;
        var yP = yC - pH;
        var yF = yP - fH;
        var op = d.status !== "complete" ? "0.4" : "0.9";
        svg.appendChild(el("rect", { x: cx - barW / 2, y: yC, width: barW, height: cH, fill: "var(--sky)", opacity: op }));
        svg.appendChild(el("rect", { x: cx - barW / 2, y: yP, width: barW, height: pH, fill: "var(--emerald)", opacity: op }));
        svg.appendChild(el("rect", { x: cx - barW / 2, y: yF, width: barW, height: fH, fill: "var(--amber)", opacity: op }));
      }
      if (idx % xStep === 0) {
        svg.appendChild(el("text", {
          x: cx, y: H - 8,
          "text-anchor": "middle", fill: "var(--text-muted)", "font-size": "10.5"
        }, fmtShortDate(d.date)));
      }
      var hit = el("rect", {
        x: pad.left + idx * slotW, y: pad.top, width: slotW, height: ph,
        fill: "transparent", style: "cursor:pointer"
      });
      var tipHtml = "<strong>" + d.date + "</strong>" +
        "<br>碳水：" + (d.carbsG !== null ? d.carbsG + "g (" + mp.carbs + "%)" : "—") +
        "<br>蛋白：" + (d.proteinG !== null ? d.proteinG + "g (" + mp.protein + "%)" : "—") +
        "<br>脂肪：" + (d.fatG !== null ? d.fatG + "g (" + mp.fat + "%)" : "—");
      hit.addEventListener("mouseenter", function (e) { showTooltip(container, tip, e.clientX, e.clientY, tipHtml); });
      hit.addEventListener("mouseleave", function () { hideTooltip(tip); });
      hit.addEventListener("click", function (e) { showTooltip(container, tip, e.clientX, e.clientY, tipHtml); });
      svg.appendChild(hit);
    });

    container.appendChild(svg);
  }

  // 7. Weekly Comparison Bar Chart
  function renderWeeklyCompareChart(container, curWeek, prevWeek) {
    container.innerHTML = "";
    if (!curWeek) {
      container.innerHTML = '<div class="empty-state">暂无周报对比数据</div>';
      return;
    }

    var metrics = [
      { label: "日均摄入 (kcal)", a: curWeek.avgIntake || 0, b: prevWeek ? (prevWeek.avgIntake || 0) : 0, unit: "" },
      { label: "手表日均耗 (kcal)", a: curWeek.avgWatchBurn || 0, b: prevWeek ? (prevWeek.avgWatchBurn || 0) : 0, unit: "" },
      { label: "日均实测赤字", a: curWeek.avgWatchDeficit || 0, b: prevWeek ? (prevWeek.avgWatchDeficit || 0) : 0, unit: "" },
      { label: "日均蛋白质 (g×10)", a: Math.round((curWeek.avgProteinG || 0) * 10), b: prevWeek ? Math.round((prevWeek.avgProteinG || 0) * 10) : 0, rawA: curWeek.avgProteinG, rawB: prevWeek ? prevWeek.avgProteinG : null, unit: "g" }
    ];

    var maxV = 1000;
    metrics.forEach(function (m) {
      if (m.a > maxV) maxV = m.a;
      if (m.b > maxV) maxV = m.b;
    });
    maxV = Math.ceil(maxV / 500) * 500;

    var W = 680, H = 220;
    var pad = { top: 24, right: 16, bottom: 38, left: 48 };
    var pw = W - pad.left - pad.right;
    var ph = H - pad.top - pad.bottom;

    function yPos(v) { return pad.top + ph - (Math.max(0, v) / maxV) * ph; }

    var svg = el("svg", { viewBox: "0 0 " + W + " " + H });
    [0, 0.5, 1].forEach(function (f) {
      var val = Math.round(maxV * f);
      var y = yPos(val);
      svg.appendChild(el("line", {
        x1: pad.left, y1: y, x2: W - pad.right, y2: y,
        stroke: "var(--border)", "stroke-dasharray": f === 0 ? undefined : "3 3"
      }));
      svg.appendChild(el("text", {
        x: pad.left - 6, y: y + 4,
        "text-anchor": "end", fill: "var(--text-muted)", "font-size": "10.5"
      }, val));
    });

    var groupW = pw / metrics.length;
    var barW = 28;
    metrics.forEach(function (m, idx) {
      var cx = pad.left + (idx + 0.5) * groupW;
      if (prevWeek) {
        var bH = (Math.max(0, m.b) / maxV) * ph;
        svg.appendChild(el("rect", {
          x: cx - barW - 4, y: yPos(m.b), width: barW, height: bH, rx: 4,
          fill: "var(--border-strong)"
        }));
        svg.appendChild(el("text", {
          x: cx - barW / 2 - 4, y: yPos(m.b) - 5,
          "text-anchor": "middle", fill: "var(--text-muted)", "font-size": "10.5", class: "tnum"
        }, m.rawB !== undefined ? (m.rawB || "—") : m.b));
      }

      var aH = (Math.max(0, m.a) / maxV) * ph;
      svg.appendChild(el("rect", {
        x: cx + 4, y: yPos(m.a), width: barW, height: aH, rx: 4,
        fill: "var(--indigo)"
      }));
      svg.appendChild(el("text", {
        x: cx + 4 + barW / 2, y: yPos(m.a) - 5,
        "text-anchor": "middle", fill: "var(--indigo)", "font-size": "10.5", "font-weight": "700", class: "tnum"
      }, m.rawA !== undefined ? (m.rawA || "—") : m.a));

      svg.appendChild(el("text", {
        x: cx, y: H - 10,
        "text-anchor": "middle", fill: "var(--text-secondary)", "font-size": "11.5", "font-weight": "600"
      }, m.label));
    });

    container.appendChild(svg);
  }

  global.FitnessCharts = {
    renderMacroDonut: renderMacroDonut,
    renderEnergyTrackBars: renderEnergyTrackBars,
    renderWeightTrendChart: renderWeightTrendChart,
    renderEnergyTrendChart: renderEnergyTrendChart,
    renderDeficitTrendChart: renderDeficitTrendChart,
    renderMacroTrendChart: renderMacroTrendChart,
    renderWeeklyCompareChart: renderWeeklyCompareChart
  };
})(window);
