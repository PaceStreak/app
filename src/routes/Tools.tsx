import { useState } from "react";
import { IntervalTimer } from "../components/IntervalTimer";
import { PlateCalculator } from "../components/PlateCalculator";
import { RestBar, useRestTimer } from "../components/RestTimer";
import { PageHeader, Segmented } from "../components/ui";
import { useMe } from "../lib/session";
import { clock, e1rm, fromMetres, parseDuration, parseNumber, toMetres, type DistanceUnit } from "../lib/units";
import { usePersistentState } from "../lib/persist";
import { t } from "../lib/i18n";

type Tool = "timer" | "intervals" | "plates" | "max" | "pace";

export default function Tools() {
  const me = useMe();
  const [tool, setTool] = usePersistentState<Tool>("tools", "timer", ["timer", "intervals", "plates", "max", "pace"]);
  return (
    <div>
      <PageHeader title={t("nav.tools")} back="/you" />
      <Segmented label={t("tools.tool")} value={tool} onChange={setTool} options={[{ value: "timer", label: t("tools.rest") }, { value: "intervals", label: t("tools.intervals") }, { value: "plates", label: t("tools.plates") }, { value: "max", label: t("tools.max") }, { value: "pace", label: t("tools.pace") }]} />
      <div className="mt-6">
        {tool === "timer" && <Timer />}
        {tool === "intervals" && <IntervalTimer />}
        {tool === "plates" && (
          <div className="card p-5">
            <PlateCalculator unit={me.profile.weight_unit} />
          </div>
        )}
        {tool === "max" && <MaxCalc unit={me.profile.weight_unit} />}
        {tool === "pace" && <PaceCalc unit={me.profile.distance_unit} />}
      </div>
    </div>
  );
}

function Timer() {
  const timer = useRestTimer();
  return (
    <>
      <div className="card flex flex-col items-center p-8">
        <p className="num text-7xl font-semibold tracking-tight">{clock(timer.running ? timer.remaining : 0)}</p>
        <div className="mt-8 grid w-full grid-cols-4 gap-2">
          {[60, 90, 120, 180].map((s) => (
            <button key={s} type="button" className="btn btn-secondary" onClick={() => timer.start(s)}>
              {clock(s)}
            </button>
          ))}
        </div>
      </div>
      <p className="mt-4 text-sm text-dim">{t("tools.timerHint")}</p>
      <RestBar timer={timer} />
    </>
  );
}

function MaxCalc({ unit }: { unit: "kg" | "lb" }) {
  const [w, setW] = useState("100");
  const [r, setR] = useState("5");
  const max = e1rm(parseNumber(w) ?? 0, Math.round(parseNumber(r) ?? 0));
  const rows = [1, 2, 3, 5, 8, 10, 12];
  return (
    <div className="card p-5">
      <div className="grid grid-cols-2 gap-3">
        <div>
          <label className="field-label" htmlFor="m-w">{t("tools.weightUnit", { unit })}</label>
          <input id="m-w" className="input num" inputMode="decimal" value={w} onChange={(e) => setW(e.target.value)} />
        </div>
        <div>
          <label className="field-label" htmlFor="m-r">{t("tools.reps")}</label>
          <input id="m-r" className="input num" inputMode="numeric" value={r} onChange={(e) => setR(e.target.value)} />
        </div>
      </div>
      {max > 0 ? (
        <>
          <p className="mt-6 text-sm text-dim">{t("tools.estimated")}</p>
          <p className="num text-4xl font-semibold tracking-tight">
            {Math.round(max * 2) / 2} <span className="text-lg text-dim">{unit}</span>
          </p>
          <table className="num mt-5 w-full text-sm">
            <thead>
              <tr className="text-left text-dim">
                <th className="py-1 font-medium">{t("tools.reps")}</th>
                <th className="py-1 font-medium">{t("tools.weight")}</th>
                <th className="py-1 font-medium">{t("tools.percent")}</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((n) => {
                const load = n === 1 ? max : max / (1 + n / 30);
                return (
                  <tr key={n} className="border-t border-line">
                    <td className="py-2">{n}</td>
                    <td className="py-2">{Math.round(load * 2) / 2} {unit}</td>
                    <td className="py-2 text-dim">{Math.round((load / max) * 100)}%</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
          <p className="mt-4 text-sm text-dim">{t("tools.epley")}</p>
        </>
      ) : (
        <p className="mt-6 text-sm text-dim">{t("tools.enterSet")}</p>
      )}
    </div>
  );
}

function PaceCalc({ unit }: { unit: DistanceUnit }) {
  const [dist, setDist] = useState("5");
  const [time, setTime] = useState("0:25");
  const m = toMetres(parseNumber(dist) ?? 0, unit);
  const sec = parseDuration(time) ?? 0;
  const perUnit = m > 0 ? sec / fromMetres(m, unit) : 0;
  const races = [
    ["5k", 5000],
    ["10k", 10000],
    [t("tools.half"), 21097.5],
    [t("tools.marathon"), 42195],
  ] as const;
  return (
    <div className="card p-5">
      <div className="grid grid-cols-2 gap-3">
        <div>
          <label className="field-label" htmlFor="p-d">{t("tools.distanceUnit", { unit })}</label>
          <input id="p-d" className="input num" inputMode="decimal" value={dist} onChange={(e) => setDist(e.target.value)} />
        </div>
        <div>
          <label className="field-label" htmlFor="p-t">{t("tools.time")}</label>
          <input id="p-t" className="input num" value={time} onChange={(e) => setTime(e.target.value)} />
        </div>
      </div>
      {perUnit > 0 && (
        <>
          <div className="mt-6 grid grid-cols-2 gap-3">
            <div>
              <p className="text-sm text-dim">{t("tools.pace")}</p>
              <p className="num text-3xl font-semibold tracking-tight">{clock(perUnit)}<span className="text-base text-dim"> /{unit}</span></p>
            </div>
            <div>
              <p className="text-sm text-dim">{t("tools.speed")}</p>
              <p className="num text-3xl font-semibold tracking-tight">{(3600 / perUnit).toFixed(1)}<span className="text-base text-dim"> {unit === "km" ? "km/h" : "mph"}</span></p>
            </div>
          </div>
          <table className="num mt-5 w-full text-sm">
            <tbody>
              {races.map(([name, metres]) => (
                <tr key={name} className="border-t border-line">
                  <td className="py-2 text-dim">{t("tools.atPace", { race: name })}</td>
                  <td className="py-2 text-right">{clock((metres / m) * sec)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </>
      )}
    </div>
  );
}

