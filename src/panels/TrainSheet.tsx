import type { Train } from "../api/types.ts";
import { formatClockTime, formatMinutesAway, minutesUntil } from "../time.ts";
import { lastReportText, reportTimeText, trainNote, trainDirectionText, trainHeading } from "../trains/trainDescription.ts";
import { LineMark } from "./LineMark.tsx";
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
    return <p className="train-sheet__muted">No upcoming stop listed.</p>;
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
  let reportLabel = "Last seen";
  let reportTime = reportTimeText(train, nowMs);
  if (!train.assigned) {
    reportLabel = "Scheduled";
    reportTime = `Scheduled for ${formatClockTime(new Date(train.positionTime))}`;
  }
  const note = trainNote(train, nowMs);
  return <>
    <section className="train-sheet__section">
      <h3 className="train-sheet__label">{reportLabel}</h3>
      <p className="train-sheet__value">{lastReportText(train)}</p>
      <p className="train-sheet__muted">{reportTime}</p>
      {note !== null && <p className="train-sheet__muted">{note}</p>}
    </section>
    <section className="train-sheet__section">
      <h3 className="train-sheet__label">Next stop</h3>
      <NextStop train={train} nowMs={nowMs} isStale={isStale} />
    </section>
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

  let body = <p className="train-sheet__muted">No live data for this train. Its trip may have ended.</p>;
  if (train !== null) {
    body = <TrainDetails train={train} nowMs={nowMs} isStale={isStale} />;
  }

  return <aside className="panel" aria-label={label}>
    <div className="panel__header">
      <div className="panel__heading">
        <div className="panel__title-row">
          <LineMark routeId={routeId} size="large" />
          <h2 className="panel__title">{title}</h2>
        </div>
      </div>
      <div className="panel__buttons">
        <button type="button" className="panel__button" onClick={onBack}>All stops</button>
        <button type="button" className="panel__close" onClick={onClose} aria-label="Close train">×</button>
      </div>
    </div>
    <div className="panel__body">{body}</div>
  </aside>;
}
