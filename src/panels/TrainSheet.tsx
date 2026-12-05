import type { Train } from "../api/types.ts";
import { formatClockTime, formatMinutesAway, minutesUntil } from "../time.ts";
import { lastReportText, placementText, reportTimeText, trainDirectionText, trainHeading } from "../trains/trainDescription.ts";
import { LineMark } from "./LineMark.tsx";
import "./Sheet.css";
import "./TrainSheet.css";

type TrainSheetProps = {
  routeId: string;
  // Null once the train has left MTA's feed, such as at the end of its trip.
  train: Train | null;
  nowMs: number;
  isStale: boolean;
  onBack: () => void;
  onClose: () => void;
};

type NextStopProps = { train: Train; nowMs: number; isStale: boolean };

function NextStop({ train, nowMs, isStale }: NextStopProps) {
  if (train.nextStop === null || train.nextStop.time === null) {
    return <p className="train-sheet__muted">The feed names no next stop.</p>;
  }
  const minutes = formatMinutesAway(minutesUntil(train.nextStop.time, nowMs));
  let timeClass = "train-sheet__estimate";
  if (isStale) {
    timeClass += " train-sheet__estimate--stale";
  }
  return <p className="train-sheet__line">
    <span>{train.nextStop.stationName}</span>
    <span className={timeClass} title="MTA's predicted time">~{formatClockTime(new Date(train.nextStop.time))}</span>
    <span className="train-sheet__muted">{minutes}</span>
  </p>;
}

function TrainDetails({ train, nowMs, isStale }: NextStopProps) {
  // An unassigned trip has no sighting: its position is the timetable's plan.
  let reportLabel = "Last report";
  let reportTime = reportTimeText(train, nowMs);
  if (!train.assigned) {
    reportLabel = "Timetable position";
    reportTime = `Planned for ${formatClockTime(new Date(train.positionTime))}`;
  }
  const placement = placementText(train, nowMs);
  return <>
    <section className="train-sheet__section">
      <h3 className="train-sheet__label">{reportLabel}</h3>
      <p className="train-sheet__value">{lastReportText(train)}</p>
      <p className="train-sheet__muted">{reportTime}</p>
    </section>
    <section className="train-sheet__section">
      <h3 className="train-sheet__label">Next stop</h3>
      <NextStop train={train} nowMs={nowMs} isStale={isStale} />
    </section>
    {placement !== null && (
      <section className="train-sheet__section">
        <h3 className="train-sheet__label">On the map</h3>
        <p className="train-sheet__muted">{placement}</p>
      </section>
    )}
  </>;
}

// design.md, Panels: the train sheet. /api/trains sends one next stop, so that is all it lists.
export function TrainSheet({ routeId, train, nowMs, isStale, onBack, onClose }: TrainSheetProps) {
  // The line mark sits beside the title, so the title leaves the line out.
  let title = "Train";
  let label = "Train";
  if (train !== null) {
    title = trainDirectionText(train);
    label = trainHeading(train);
  }

  let body = <p className="train-sheet__muted">This train is no longer in MTA's feed. Its trip may have ended.</p>;
  if (train !== null) {
    body = <TrainDetails train={train} nowMs={nowMs} isStale={isStale} />;
  }

  return <aside className="sheet" aria-label={label}>
    <div className="sheet__header">
      <div className="sheet__heading">
        <div className="sheet__title-row">
          <LineMark routeId={routeId} size="large" />
          <h2 className="sheet__title">{title}</h2>
        </div>
      </div>
      <div className="sheet__buttons">
        <button type="button" className="sheet__button" onClick={onBack}>Line</button>
        <button type="button" className="sheet__button sheet__button--close" onClick={onClose} aria-label="Close train">×</button>
      </div>
    </div>
    <div className="sheet__body">{body}</div>
  </aside>;
}
