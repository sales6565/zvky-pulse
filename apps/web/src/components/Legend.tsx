/** Status legend (prototype legendRow). Colours come from the fixed status tokens in pulse.css. */
export function Legend() {
  return (
    <div className="legend-row" aria-label="Legend">
      <span>
        <span className="sw" style={{ background: 'linear-gradient(90deg,#3E5BD8 0 50%,#B83A93 50%)' }} />
        Booked (client colour)
      </span>
      <span>
        <span className="sw idle" />
        Idle
      </span>
      <span>
        <span className="sw training" />
        Training
      </span>
      <span>
        <span className="sw leave" />
        Leave
      </span>
      <span>
        <span className="sw off" />
        Holiday / weekend
      </span>
      <span>
        <span className="sw unplanned" />
        Not booked
      </span>
      <span>
        <b className="warnmark">!</b> Double-booked
      </span>
    </div>
  );
}
