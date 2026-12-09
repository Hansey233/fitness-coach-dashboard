/**
 * Pure HTML5 Canvas 2x Retina Daily Summary Poster Generator (750px logical width).
 */
(function (global) {
  "use strict";

  var FONT = '-apple-system, BlinkMacSystemFont, "PingFang SC", "Microsoft YaHei", sans-serif';

  function wrapLines(ctx, text, maxWidth) {
    if (!text) return [];
    var chars = String(text).split("");
    var lines = [];
    var cur = "";
    for (var i = 0; i < chars.length; i++) {
      var test = cur + chars[i];
      if (ctx.measureText(test).width > maxWidth && cur.length > 0) {
        lines.push(cur);
        cur = chars[i];
      } else {
        cur = test;
      }
    }
    if (cur) lines.push(cur);
    return lines;
  }

  function roundRect(ctx, x, y, w, h, r, fill, stroke) {
    ctx.beginPath();
    ctx.moveTo(x + r, y);
    ctx.lineTo(x + w - r, y);
    ctx.quadraticCurveTo(x + w, y, x + w, y + r);
    ctx.lineTo(x + w, y + h - r);
    ctx.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
    ctx.lineTo(x + r, y + h);
    ctx.quadraticCurveTo(x, y + h, x, y + h - r);
    ctx.lineTo(x, y + r);
    ctx.quadraticCurveTo(x, y, x + r, y);
    ctx.closePath();
    if (fill) {
      ctx.fillStyle = fill;
      ctx.fill();
    }
    if (stroke) {
      ctx.strokeStyle = stroke;
      ctx.lineWidth = 1;
      ctx.stroke();
    }
  }

  function generateDailyPosterDataUrl(day, dataset) {
    var W = 750;
    var PAD = 32;
    var CW = W - PAD * 2;

    // Measure dynamic text blocks using an offscreen context
    var probe = document.createElement("canvas").getContext("2d");
    probe.font = "14px " + FONT;
    var workoutLines = wrapLines(probe, day.workout || "无专项训练记录", CW - 40);
    var noteLines = wrapLines(probe, day.note || "今日暂无备注", CW - 40);

    var mealsHeight = 0;
    var meals = day.meals || [];
    if (meals.length === 0) {
      mealsHeight = 68;
    } else {
      meals.forEach(function (m) {
        mealsHeight += 42 + (m.items.length * 34) + 14;
      });
    }

    var totalH =
      146 + // Header
      106 + // 4 KPI tiles
      128 + // Energy & workout box
      (workoutLines.length * 22) +
      118 + // Macros box
      52 + mealsHeight + // Meals section
      72 + (noteLines.length * 22) + // Notes box
      56; // Footer

    var canvas = document.createElement("canvas");
    canvas.width = W * 2;
    canvas.height = totalH * 2;
    var ctx = canvas.getContext("2d");
    ctx.scale(2, 2);

    // Background
    ctx.fillStyle = "#F6F7F9";
    ctx.fillRect(0, 0, W, totalH);

    // Header banner
    roundRect(ctx, PAD, 24, CW, 108, 18, "#FFFFFF", "#E5E7EB");
    ctx.fillStyle = "#4F46E5";
    roundRect(ctx, PAD + 20, 42, 92, 24, 12, "rgba(79,70,229,0.12)");
    ctx.font = "600 12px " + FONT;
    ctx.fillStyle = "#4F46E5";
    ctx.fillText("每日汇报长图", PAD + 30, 58);

    ctx.font = "700 26px " + FONT;
    ctx.fillStyle = "#111827";
    ctx.fillText(day.date + " · " + day.weekday, PAD + 20, 96);

    ctx.font = "500 13px " + FONT;
    ctx.fillStyle = "#6B7280";
    var badgeLine = day.dayType || "日常记录";
    if (day.waistCm !== null) badgeLine += "  |  腰围 " + day.waistCm + "cm";
    if (day.skinfoldMm !== null) badgeLine += "  |  体脂夹 " + day.skinfoldMm + "mm";
    ctx.fillText(badgeLine, PAD + 20, 118);

    var y = 148;

    // 4 KPI tiles
    var kpis = [
      { label: "空腹体重", val: day.weightKg !== null ? day.weightKg + " kg" : "未称重", color: "#4F46E5" },
      { label: "实际总摄入", val: day.actualIntake !== null ? day.actualIntake + " kcal" : "待录入", color: "#0284C7" },
      { label: "手表总消耗", val: day.watchTotalBurn !== null ? day.watchTotalBurn + " kcal" : "待录入", color: "#059669" },
      { label: "手表实测赤字", val: day.watchDeficit !== null ? (day.watchDeficit >= 0 ? "+" : "") + day.watchDeficit + " kcal" : "待对账", color: (day.watchDeficit !== null && day.watchDeficit < 0) ? "#E11D48" : "#059669" }
    ];
    var tileW = (CW - 30) / 4;
    kpis.forEach(function (k, idx) {
      var tx = PAD + idx * (tileW + 10);
      roundRect(ctx, tx, y, tileW, 88, 14, "#FFFFFF", "#E5E7EB");
      ctx.font = "600 12px " + FONT;
      ctx.fillStyle = "#6B7280";
      ctx.fillText(k.label, tx + 14, y + 28);
      ctx.font = "700 20px " + FONT;
      ctx.fillStyle = k.color;
      ctx.fillText(k.val, tx + 14, y + 62);
    });
    y += 104;

    // Workout & Dual-track summary
    var workBoxH = 108 + workoutLines.length * 22;
    roundRect(ctx, PAD, y, CW, workBoxH, 16, "#FFFFFF", "#E5E7EB");
    ctx.font = "700 15px " + FONT;
    ctx.fillStyle = "#111827";
    ctx.fillText("运动与双轨能耗", PAD + 20, y + 30);

    ctx.font = "14px " + FONT;
    ctx.fillStyle = "#374151";
    workoutLines.forEach(function (line, li) {
      ctx.fillText(line, PAD + 20, y + 58 + li * 22);
    });

    var ty = y + 66 + workoutLines.length * 22;
    ctx.font = "13px " + FONT;
    ctx.fillStyle = "#4B5563";
    ctx.fillText(
      "手表轨：基础 " + (day.bmrKcal || 1825) + " + 圆环 " + (day.watchRingBurn !== null ? day.watchRingBurn : "—") +
      " = " + (day.watchTotalBurn !== null ? day.watchTotalBurn : "—") + " kcal   |   " +
      "算法轨：总耗 " + (day.algoTotalBurn !== null ? day.algoTotalBurn : "—") + " kcal (赤字 " +
      (day.algoDeficit !== null ? day.algoDeficit : "—") + ")",
      PAD + 20, ty
    );
    y += workBoxH + 14;

    // Macros bar & summary
    roundRect(ctx, PAD, y, CW, 102, 16, "#FFFFFF", "#E5E7EB");
    ctx.font = "700 15px " + FONT;
    ctx.fillStyle = "#111827";
    ctx.fillText("三大营养素与饮水", PAD + 20, y + 30);

    var mp = day.macroPct || { carbs: 0, protein: 0, fat: 0 };
    var barX = PAD + 20, barY = y + 44, barW = CW - 40, barH = 12;
    roundRect(ctx, barX, barY, barW, barH, 6, "#F1F3F6");
    if (mp.carbs + mp.protein + mp.fat > 0) {
      var cw = barW * (mp.carbs / 100);
      var pw = barW * (mp.protein / 100);
      var fw = Math.max(0, barW - cw - pw);
      ctx.fillStyle = "#0284C7";
      ctx.fillRect(barX, barY, cw, barH);
      ctx.fillStyle = "#059669";
      ctx.fillRect(barX + cw, barY, pw, barH);
      ctx.fillStyle = "#D97706";
      ctx.fillRect(barX + cw + pw, barY, fw, barH);
    }

    var mt = day.macroTargets;
    var cStr = day.carbsG !== null ? (mt ? day.carbsG + "/" + mt.carbsG + "g" : day.carbsG + "g (" + mp.carbs + "%)") : "—";
    var pStr = day.proteinG !== null ? (mt ? day.proteinG + "/" + mt.proteinG + "g" : day.proteinG + "g (" + mp.protein + "%)") : "—";
    var fStr = day.fatG !== null ? (mt ? day.fatG + "/" + mt.fatG + "g" : day.fatG + "g (" + mp.fat + "%)") : "—";
    var waterTarget = (dataset && dataset.targets && dataset.targets.waterTargetL) || 3;
    var fiberTarget = (dataset && dataset.targets && dataset.targets.fiberTargetG) || 25;

    ctx.font = "600 12.5px " + FONT;
    ctx.fillStyle = "#374151";
    ctx.fillText(
      "碳水 " + cStr +
      "  ·  蛋白 " + pStr +
      "  ·  脂肪 " + fStr +
      "  ·  纤维 " + (day.fiberG !== null ? day.fiberG + "/" + fiberTarget + "g" : "—") +
      "  ·  饮水 " + (day.waterL !== null ? day.waterL + "/" + waterTarget + "L" : "—"),
      PAD + 20, y + 84
    );
    y += 116;

    // Meals section
    ctx.font = "700 15px " + FONT;
    ctx.fillStyle = "#111827";
    ctx.fillText("当日三餐与加餐明细", PAD + 4, y + 20);
    y += 34;

    if (meals.length === 0) {
      roundRect(ctx, PAD, y, CW, 56, 14, "#FFFFFF", "#E5E7EB");
      ctx.font = "13px " + FONT;
      ctx.fillStyle = "#6B7280";
      ctx.fillText("当日暂未录入具体食材明细", PAD + 20, y + 33);
      y += 70;
    } else {
      meals.forEach(function (m) {
        var boxH = 42 + m.items.length * 34;
        roundRect(ctx, PAD, y, CW, boxH, 14, "#FFFFFF", "#E5E7EB");
        ctx.fillStyle = "#F1F3F6";
        ctx.fillRect(PAD + 1, y + 1, CW - 2, 38);

        ctx.font = "700 14px " + FONT;
        ctx.fillStyle = "#111827";
        ctx.fillText(m.meal, PAD + 16, y + 25);

        ctx.font = "600 12.5px " + FONT;
        ctx.fillStyle = "#4B5563";
        var mSum = m.kcal + " kcal  (C " + m.carbsG + "g / P " + m.proteinG + "g / F " + m.fatG + "g)";
        ctx.fillText(mSum, PAD + CW - ctx.measureText(mSum).width - 16, y + 25);

        m.items.forEach(function (it, ii) {
          var iy = y + 42 + ii * 34;
          if (ii > 0) {
            ctx.strokeStyle = "#F1F3F6";
            ctx.beginPath();
            ctx.moveTo(PAD + 16, iy);
            ctx.lineTo(PAD + CW - 16, iy);
            ctx.stroke();
          }
          ctx.font = "600 13px " + FONT;
          ctx.fillStyle = "#111827";
          var title = it.food + (it.weightG !== null ? " (" + it.weightG + "g)" : "");
          ctx.fillText(title, PAD + 16, iy + 22);

          ctx.font = "12px " + FONT;
          ctx.fillStyle = "#6B7280";
          var rightTxt = it.kcal + " kcal · C" + it.carbsG + " / P" + it.proteinG + " / F" + it.fatG;
          ctx.fillText(rightTxt, PAD + CW - ctx.measureText(rightTxt).width - 16, iy + 22);
        });
        y += boxH + 12;
      });
    }

    // Notes
    var noteBoxH = 54 + noteLines.length * 22;
    roundRect(ctx, PAD, y, CW, noteBoxH, 16, "#FFFFFF", "#E5E7EB");
    ctx.font = "700 15px " + FONT;
    ctx.fillStyle = "#111827";
    ctx.fillText("身体反馈与备注", PAD + 20, y + 28);
    ctx.font = "13.5px " + FONT;
    ctx.fillStyle = "#374151";
    noteLines.forEach(function (line, li) {
      ctx.fillText(line, PAD + 20, y + 54 + li * 22);
    });
    y += noteBoxH + 18;

    // Footer
    ctx.font = "12px " + FONT;
    ctx.fillStyle = "#9CA3AF";
    var footer = (dataset.title || "每日减脂与训练看板") + "  ·  同步于 " + (dataset.syncedAt || "");
    ctx.fillText(footer, PAD + (CW - ctx.measureText(footer).width) / 2, y + 14);

    return canvas.toDataURL("image/png");
  }

  global.FitnessPoster = {
    generateDailyPosterDataUrl: generateDailyPosterDataUrl
  };
})(window);
