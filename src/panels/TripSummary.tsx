import type { Journey } from "../api/types.ts";
import { lineLabel } from "../lineColors.ts";
import { formatClockTime } from "../time.ts";
import { STANDALONE_SIGNS } from "../trains/trainDescription.ts";
import { tripHeadline } from "../trips/tripPlanning.ts";
import { tripSteps } from "../trips/tripSteps.ts";
import type { TripStep } from "../trips/tripSteps.ts";
import { LineMark } from "./LineMark.tsx";
import "./TripSummary.css";

export type TripSummaryStatus =
  | { kind: "loading" }
  | { kind: "shown"; journey: Journey; closuresAvoided: string[] }
  | { kind: "failed"; message: string };

type TripSummaryProps = {
  status: TripSummaryStatus;
  startName: string;
  destinationName: string;
  nowMs: number;
  onPlanAgain: () => void;
};

export function TripSummary({ status, startName, destinationName, nowMs, onPlanAgain }: TripSummaryProps) {
  let details = null;
  if (status.kind === "shown") {
    details = (
      <TripSummaryDetails
        journey={status.journey}
        closuresAvoided={status.closuresAvoided}
        startName={startName}
        destinationName={destinationName}
      />
    );
  }

  return (
    <section className="trip-summary" aria-label={`Trip to ${destinationName}`}>
      <div className="trip-summary__header" aria-live="polite">
        <TripSummaryHeadline status={status} nowMs={nowMs} onPlanAgain={onPlanAgain} />
      </div>
      {details}
    </section>
  );
}

type TripSummaryHeadlineProps = { status: TripSummaryStatus; nowMs: number; onPlanAgain: () => void };

function TripSummaryHeadline({ status, nowMs, onPlanAgain }: TripSummaryHeadlineProps) {
  if (status.kind === "loading") {
    return <p className="trip-summary__detail">Planning trip...</p>;
  }
  if (status.kind === "failed") {
    return <p className="trip-summary__detail trip-summary__detail--problem">{status.message}</p>;
  }
  const headline = tripHeadline(status.journey, nowMs);
  return (
    <>
      <p className="trip-summary__arrive">{headline.arrive}</p>
      <p className="trip-summary__detail">{headline.detail}</p>
      {headline.missed && (
        <button type="button" className="trip-summary__plan-again" onClick={onPlanAgain}>
          Plan again
        </button>
      )}
    </>
  );
}

type TripSummaryDetailsProps = {
  journey: Journey;
  closuresAvoided: string[];
  startName: string;
  destinationName: string;
};

function TripSummaryDetails({ journey, closuresAvoided, startName, destinationName }: TripSummaryDetailsProps) {
  const steps = tripSteps(journey, startName, destinationName);
  const arrivalText = formatClockTime(new Date(journey.arrival));

  return (
    <div className="trip-summary__scroll">
      <ol className="trip-summary__steps" aria-label="Trip steps">
        {steps.map((step, index) => (
          <li key={index} className={`trip-summary__step trip-summary__step--${step.kind}`}>
            <TripStepBody step={step} />
          </li>
        ))}
        <li className="trip-summary__step trip-summary__step--arrival">
          <p className="trip-summary__step-title">Arrive at {destinationName}</p>
          <p className="trip-summary__step-detail">{arrivalText}</p>
        </li>
      </ol>
      <p className="trip-summary__note">Based on the schedule, not live trains.</p>
      {closuresAvoided.map((headline) => (
        <p key={headline} className="trip-summary__closure">Avoids a closure: {headline}</p>
      ))}
    </div>
  );
}

type TripStepBodyProps = { step: TripStep };

function TripStepBody({ step }: TripStepBodyProps) {
  if (step.kind === "change") {
    return (
      <>
        <p className="trip-summary__step-title">Change trains at {step.stationName}</p>
        <p className="trip-summary__step-detail">{step.minutes} min between platforms</p>
      </>
    );
  }
  if (step.kind === "walk") {
    return (
      <>
        <p className="trip-summary__step-title">Walk to {step.toName}</p>
        <p className="trip-summary__step-detail">{step.minutes} min</p>
      </>
    );
  }
  const routeLabel = lineLabel(step.routeId);
  let stopsText = `${step.stopCount} stops`;
  if (step.stopCount === 1) {
    stopsText = "1 stop";
  }
  let toward = null;
  if (step.toward !== null) {
    toward = <p className="trip-summary__toward">{towardText(step.toward)}</p>;
  }

  return (
    <>
      <div className="trip-summary__ride-heading">
        <LineMark routeId={step.routeId} size="medium" />
        <div>
          <p className="trip-summary__step-title">Take the {routeLabel}</p>
          {toward}
        </div>
      </div>
      {/* A small timetable: labels, then the station names lined up in one column, then the times,
          so a rider can run their eye straight down to where they get on and off. */}
      <dl className="trip-summary__stops">
        <dt className="trip-summary__stop-label">Board</dt>
        <dd className="trip-summary__stop-name">{step.fromName}</dd>
        <dd className="trip-summary__stop-time">{step.departureText}</dd>
        <dt className="trip-summary__stop-label">Get off</dt>
        <dd className="trip-summary__stop-name">{step.toName}</dd>
        <dd className="trip-summary__stop-time">{step.arrivalText}</dd>
      </dl>
      <p className="trip-summary__step-detail">{step.minutes} min, {stopsText}</p>
    </>
  );
}

function towardText(toward: string): string {
  if (STANDALONE_SIGNS.has(toward)) {
    return toward;
  }
  return `toward ${toward}`;
}
