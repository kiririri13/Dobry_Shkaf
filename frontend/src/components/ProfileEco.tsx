import Link from "next/link";
import { useEffect, useState } from "react";
import { api } from "@/lib/api";
import type { EcoStats, ItemPage, Transfer } from "@/lib/types";
import RequestStatus from "./RequestStatus";

const monthFormat = new Intl.DateTimeFormat("ru-RU", { month: "short" });
const numberFormat = new Intl.NumberFormat("ru-RU", { maximumFractionDigits: 1 });
const weightFormat = new Intl.NumberFormat("ru-RU", { maximumFractionDigits: 3 });
const percentFormat = new Intl.NumberFormat("ru-RU", { style: "percent", maximumFractionDigits: 1 });
const categoryColors = ["#183f2e", "#2f7958", "#3bac7b", "#97c7a8"];

function kilograms(value: number | null | undefined) {
  return value == null ? "—" : weightFormat.format(value) + " кг";
}

type ItemEco = {
  event: { active: boolean; creditedAt: string } | null;
  credits: { lineId: string; co2eKg: number | null; weightKg: number | null; counted: boolean }[];
  recalculations: { lineId: string; co2eKg: number; coefficientVersion: number }[];
};

function useItemEcology(enabled: boolean) {
  const [attempt, setAttempt] = useState(0);
  const [result, setResult] = useState<{ attempt: number; items?: Record<string, ItemEco>; error?: string }>();

  useEffect(() => {
    if (!enabled) return;
    const controller = new AbortController();
    const { signal } = controller;

    async function load() {
      const itemIds = new Set<string>();
      let totalPages = 1;
      for (let page = 0; page < totalPages; page++) {
        const listings = await api<ItemPage>("/items?mine=true&page=" + page, { signal });
        totalPages = listings.totalPages;
        for (const { id, status } of listings.items) {
          if (status === "TRANSFERRED" || status === "CLOSED") itemIds.add(id);
        }
      }
      const responses = await Promise.allSettled([...itemIds].map(async (id) => {
        const data = await api<ItemEco>("/items/" + encodeURIComponent(id) + "/eco", { signal });
        return { id, data };
      }));
      const items: Record<string, ItemEco> = {};
      let error: string | undefined;
      for (const response of responses) {
        if (response.status === "fulfilled") items[response.value.id] = response.value.data;
        else error = "Не удалось загрузить массу учтенных вещей.";
      }
      if (!signal.aborted) setResult({ attempt, items, error });
    }

    void load().catch(() => {
      if (!signal.aborted) setResult({ attempt, error: "Не удалось загрузить объявления для расчета массы." });
    });
    return () => controller.abort();
  }, [enabled, attempt]);

  const current = enabled && result?.attempt === attempt ? result : undefined;
  return {
    items: current?.items,
    loading: enabled && !current,
    error: current?.error,
    retry: () => setAttempt((value) => value + 1),
  };
}

function EcoCategories({ categories }: { categories?: EcoStats["byCategory"] }) {
  const rows = (categories ?? []).filter(({ quantity }) => quantity > 0).sort((a, b) => b.quantity - a.quantity);
  const total = rows.reduce((sum, row) => sum + row.quantity, 0);
  const groups = rows.length <= categoryColors.length ? rows : [
    ...rows.slice(0, 3),
    { code: "other", name: "Другие категории", quantity: rows.slice(3).reduce((sum, row) => sum + row.quantity, 0) },
  ];
  let offset = 0;
  const segments = groups.map((row, index) => {
    const start = offset;
    const share = row.quantity / total;
    offset += share * 100;
    return { ...row, share, start, end: offset, color: categoryColors[index] };
  });
  const gradient = total ? `conic-gradient(${segments.map(({ start, end, color }) => `${color} ${start}% ${end}%`).join(", ")})` : undefined;

  return <section className="eco-categories">
    <h2>Вклад по категориям</h2>
    <div className="eco-category-summary">
      <div className="eco-ring" style={{ background: gradient }}>
        <span>{categories ? numberFormat.format(total) : "—"}<small>шт.</small></span>
      </div>
      {rows.length > 0 ? <ul className="activity-list eco-category-list">
        {rows.map(({ code, name, quantity }, index) => <li key={code}>
          <span className="eco-category-dot" style={{ background: categoryColors[Math.min(index, categoryColors.length - 1)] }} />
          <span>{name}</span><span>{numberFormat.format(quantity)} шт. · {percentFormat.format(quantity / total)}</span>
        </li>)}
      </ul> : <p>Нет данных по категориям</p>}
    </div>
  </section>;
}

function EcoActivity({ transfer, eco }: { transfer: Transfer & { completedAt: string }; eco?: ItemEco }) {
  const { id, item, completedAt, myRole } = transfer;
  const action = item.deliveryMethod === "EXCHANGE" ? "Обмен: " : myRole === "GIVER" ? "Передано: " : "Получено: ";
  const estimates = eco?.event?.active ? eco.credits.filter((credit) => credit.counted).map((credit) => {
    const latest = eco.recalculations.filter((entry) => entry.lineId === credit.lineId)
      .sort((a, b) => b.coefficientVersion - a.coefficientVersion)[0];
    return latest?.co2eKg ?? credit.co2eKg;
  }).filter((value) => value !== null) : [];
  const co2 = estimates.length ? estimates.reduce((total, value) => total + value, 0) : null;

  return <article className="card eco-activity">
    <div className="eco-activity-photo">{item.photoUrl && <img src={item.photoUrl} alt="" />}</div>
    <div className="eco-activity-details">
      <Link href={"/profile/transfers/" + encodeURIComponent(id)}>{action}{item.title}</Link>
      <time dateTime={completedAt}>{new Date(completedAt).toLocaleDateString("ru-RU")}</time>
      {co2 !== null && <span className="badge">{kilograms(co2)} CO₂</span>}
    </div>
  </article>;
}

export default function ProfileEco({ stats, completedTransfers, transfers }: {
  stats?: EcoStats;
  completedTransfers?: number;
  transfers?: Transfer[];
}) {
  const [period, setPeriod] = useState("year");
  const recent = (transfers ?? []).filter((entry): entry is Transfer & { completedAt: string } =>
    entry.status === "COMPLETED" && Boolean(entry.completedAt))
    .sort((a, b) => Date.parse(b.completedAt) - Date.parse(a.completedAt));
  const given = recent.filter((entry) => entry.myRole === "GIVER");
  const ecology = useItemEcology(Boolean(transfers));
  const monthlyWeights = new Map<number, number>();
  for (const { event, credits } of Object.values(ecology.items ?? {})) {
    if (!event?.active) continue;
    const weight = credits.reduce((sum, credit) => sum + (credit.counted ? credit.weightKg ?? 0 : 0), 0);
    const date = new Date(event.creditedAt);
    const month = new Date(date.getFullYear(), date.getMonth(), 1).getTime();
    monthlyWeights.set(month, (monthlyWeights.get(month) ?? 0) + weight);
  }

  const now = new Date();
  const monthCount = period === "year" ? 12 : 6;
  const months = Array.from({ length: monthCount }, (_, index) => {
    const start = new Date(now.getFullYear(), now.getMonth() - monthCount + 1 + index, 1);
    return { label: monthFormat.format(start).replace(/\.$/, ""), total: monthlyWeights.get(start.getTime()) ?? 0 };
  });
  const peak = Math.max(...months.map(({ total }) => total));
  const step = Math.max(0.001, Math.ceil(peak / 3 * 1000) / 1000);
  const co2 = stats?.contribution.co2eKg;
  const exchanges = given.filter(({ item }) => item.deliveryMethod === "EXCHANGE").length;
  const metrics = transfers ? [
    ["home-package.svg", "Передано", given.length - exchanges],
    ["review-repeat.svg", "Обменяно", exchanges],
    ["home-truck.svg", "Оценочная масса вещей", kilograms(stats?.contribution.weightKg)],
  ] as const : [["home-package.svg", "Завершенные передачи", stats?.completedTransfers ?? completedTransfers ?? "—"]] as const;

  return <div className="profile-eco-layout">
    <section className="panel eco-totals">
      <h2>Оценочный вклад в CO₂</h2>
      <p>{kilograms(co2)}</p>
      {stats?.estimateNotice && <small>{co2 == null
        ? "Оценка появится после передачи вещи, для типа которой есть коэффициент CO₂."
        : "Сумма включает вещи, для которых доступна оценка CO₂."}</small>}
    </section>
    <dl className="eco-counts">
      {metrics.map(([icon, label, value]) => <div key={label}>
        <img src={"/design/" + icon} alt="" />
        <dt>{label}</dt><dd>{value}</dd>
      </div>)}
    </dl>
    <section className="panel eco-trend">
      <header>
        <div>
          <h2>Динамика вклада</h2>
          {transfers && <p>Масса учтенных вещей, кг</p>}
        </div>
        {transfers && <select aria-label="Период графика" value={period} onChange={(event) => setPeriod(event.target.value)}>
          <option value="year">За год</option>
          <option value="half-year">За полгода</option>
        </select>}
      </header>
      {!transfers && <p>Данные по месяцам доступны в личном профиле.</p>}
      <RequestStatus loading={ecology.loading} error={ecology.error} retry={ecology.retry} />
      {transfers && !ecology.loading && !ecology.error && (peak > 0
        ? <div className="eco-plot">
          <div className="eco-scale" aria-hidden="true">{[3, 2, 1, 0].map((line) => <span key={line}>{weightFormat.format(line * step)}</span>)}</div>
          <ul className="eco-chart" aria-label="Масса учтенных вещей по месяцам" style={{ gridTemplateColumns: `repeat(${months.length}, minmax(0, 1fr))` }}>
            {months.map(({ label, total }) => {
              const caption = `${label}: ${kilograms(total)}`;
              return <li key={label} aria-label={caption} title={caption}>
                <div className="eco-bar">{total > 0 && <span style={{ height: `${total / (3 * step) * 100}%` }} />}</div>
                <span>{label}</span>
              </li>;
            })}
          </ul>
        </div>
        : <p>За выбранный период нет данных о массе учтенных вещей.</p>)}
    </section>
    <EcoCategories categories={stats?.byCategory} />
    {transfers && <section className="eco-recent">
      <h2>Последняя активность</h2>
      {recent.length ? <div className="eco-activities">
        {recent.slice(0, 3).map((transfer) => <EcoActivity key={transfer.id} transfer={transfer} eco={transfer.myRole === "GIVER" ? ecology.items?.[transfer.item.id] : undefined} />)}
      </div> : <p>Завершенных передач пока нет.</p>}
    </section>}
  </div>;
}
