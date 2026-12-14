const BRT_OFFSET_MS = -3 * 60 * 60 * 1000;

function formatBrtDate(ms) {
  return new Date(ms + BRT_OFFSET_MS).toISOString().slice(0, 10);
}

function formatBrtHour(isoUtc) {
  const ms = new Date(isoUtc).getTime();
  if (Number.isNaN(ms)) return "";
  const d = new Date(ms + BRT_OFFSET_MS);
  return `${String(d.getUTCHours()).padStart(2, "0")}h`;
}

async function queryVercelAnalytics(path, params, token) {
  const qs = new URLSearchParams(params);
  const url = `https://api.vercel.com/v1/query/web-analytics/${path}?${qs.toString()}`;
  const response = await fetch(url, {
    method: "GET",
    headers: {
      Authorization: `Bearer ${token}`,
      Accept: "application/json"
    }
  });
  if (!response.ok) {
    const errText = await response.text().catch(() => "");
    throw new Error(`Vercel Analytics API ${response.status}: ${errText.slice(0, 200)}`);
  }
  return response.json();
}

function sumRows(rows) {
  let visitors = 0;
  let pageviews = 0;
  for (const row of Array.isArray(rows) ? rows : []) {
    visitors += Number(row.visitors || 0);
    pageviews += Number(row.pageviews || 0);
  }
  return { visitors, pageviews };
}

module.exports = async function handler(req, res) {
  res.setHeader("Cache-Control", "no-store, no-cache, must-revalidate");
  res.setHeader("Content-Type", "application/json; charset=utf-8");

  if (req.method !== "GET") {
    return res.status(405).json({ error: "Método não permitido." });
  }

  const expectedPass = process.env.ADMIN_PASSWORD || "210845";
  const providedPass = String(req.headers["x-admin-password"] || "").trim();
  if (!providedPass || providedPass !== expectedPass) {
    return res.status(401).json({ error: "Acesso não autorizado ao painel de métricas." });
  }

  const token = process.env.VERCEL_ACCESS_TOKEN;
  const projectId = process.env.VERCEL_PROJECT_ID || "prj_toJ5w6M1sGs3NJuTgS1n3AGlUuld";
  const teamId = process.env.VERCEL_TEAM_ID || "team_PlBjRGKNKhAA1IEGh5Dcv9UQ";

  if (!token) {
    return res.status(500).json({ error: "Token do Vercel Analytics não configurado no servidor." });
  }

  try {
    const nowMs = Date.now();
    const brtNow = new Date(nowMs + BRT_OFFSET_MS);
    const todayStartUtcMs = Date.UTC(
      brtNow.getUTCFullYear(),
      brtNow.getUTCMonth(),
      brtNow.getUTCDate(),
      3,
      0,
      0,
      0
    );
    const yesterdayStartUtcMs = todayStartUtcMs - 24 * 60 * 60 * 1000;

    const sinceTodayUtc = new Date(todayStartUtcMs).toISOString();
    const sinceYesterdayUtc = new Date(yesterdayStartUtcMs).toISOString();
    const untilNowUtc = new Date(nowMs).toISOString();

    const todayBrtStr = formatBrtDate(nowMs);
    const todayUtcStr = new Date(nowMs).toISOString().slice(0, 10);
    const sevenDaysAgoStr = new Date(nowMs - 6 * 24 * 60 * 60 * 1000).toISOString().slice(0, 10);
    const thirtyDaysAgoStr = new Date(nowMs - 29 * 24 * 60 * 60 * 1000).toISOString().slice(0, 10);

    const baseParams = { teamId, projectId };

    const [
      todayDeviceRes,
      todayHourlyRes,
      yesterdayDeviceRes,
      last7CountRes,
      last30CountRes,
      dailySeriesRes,
      devices7dRes
    ] = await Promise.all([
      queryVercelAnalytics("visits/aggregate", { ...baseParams, since: sinceTodayUtc, until: untilNowUtc, by: "deviceType", limit: "10" }, token),
      queryVercelAnalytics("visits/aggregate", { ...baseParams, since: sinceTodayUtc, until: untilNowUtc, by: "hour", limit: "30" }, token),
      queryVercelAnalytics("visits/aggregate", { ...baseParams, since: sinceYesterdayUtc, until: sinceTodayUtc, by: "deviceType", limit: "10" }, token),
      queryVercelAnalytics("visits/count", { ...baseParams, since: sevenDaysAgoStr, until: todayUtcStr }, token),
      queryVercelAnalytics("visits/count", { ...baseParams, since: thirtyDaysAgoStr, until: todayUtcStr }, token),
      queryVercelAnalytics("visits/aggregate", { ...baseParams, since: thirtyDaysAgoStr, until: todayUtcStr, by: "day", limit: "40" }, token),
      queryVercelAnalytics("visits/aggregate", { ...baseParams, since: sevenDaysAgoStr, until: todayUtcStr, by: "deviceType", limit: "10" }, token)
    ]);

    const todayTotals = sumRows(todayDeviceRes.data);
    const yesterdayTotals = sumRows(yesterdayDeviceRes.data);

    const hourlyToday = (Array.isArray(todayHourlyRes.data) ? todayHourlyRes.data : []).map((row) => ({
      hour: formatBrtHour(row.timestamp),
      timestamp: row.timestamp,
      visitors: Number(row.visitors || 0),
      pageviews: Number(row.pageviews || 0)
    }));

    const dailyAll = (Array.isArray(dailySeriesRes.data) ? dailySeriesRes.data : []).map((row) => ({
      date: String(row.timestamp || "").slice(0, 10),
      visitors: Number(row.visitors || 0),
      pageviews: Number(row.pageviews || 0)
    }));

    let mobile7d = 0;
    let desktop7d = 0;
    let other7d = 0;
    for (const row of Array.isArray(devices7dRes.data) ? devices7dRes.data : []) {
      const v = Number(row.visitors || 0);
      const dtype = String(row.deviceType || "").toLowerCase();
      if (dtype === "mobile" || dtype === "tablet") mobile7d += v;
      else if (dtype === "desktop") desktop7d += v;
      else other7d += v;
    }

    return res.status(200).json({
      ok: true,
      timeZone: "America/Sao_Paulo",
      updatedAt: untilNowUtc,
      today: {
        date: todayBrtStr,
        visitors: todayTotals.visitors,
        pageviews: todayTotals.pageviews,
        hourly: hourlyToday
      },
      yesterday: {
        date: formatBrtDate(yesterdayStartUtcMs),
        visitors: yesterdayTotals.visitors,
        pageviews: yesterdayTotals.pageviews
      },
      last7Days: {
        visitors: Number((last7CountRes.data && last7CountRes.data.visitors) || 0),
        pageviews: Number((last7CountRes.data && last7CountRes.data.pageviews) || 0)
      },
      last30Days: {
        visitors: Number((last30CountRes.data && last30CountRes.data.visitors) || 0),
        pageviews: Number((last30CountRes.data && last30CountRes.data.pageviews) || 0)
      },
      dailySeries: dailyAll.slice(-14),
      devices7d: {
        mobile: mobile7d,
        desktop: desktop7d,
        other: other7d
      }
    });
  } catch (err) {
    console.error("Erro no endpoint /api/analytics:", err);
    return res.status(502).json({
      error: "Não foi possível consultar o Vercel Analytics no momento.",
      detail: err.message
    });
  }
};
