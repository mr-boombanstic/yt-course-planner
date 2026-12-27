import React, { useEffect, useState } from 'react';
import { Coffee, Pause, Play, RotateCcw, Timer } from 'lucide-react';
import { formatTimestamp } from '../lib/format';

interface Props {
  workMinutes: number;
  breakMinutes: number;
  onFocusComplete: () => void;
}

export const PomodoroBar: React.FC<Props> = ({ workMinutes, breakMinutes, onFocusComplete }) => {
  const [phase, setPhase] = useState<'focus' | 'break'>('focus');
  const [running, setRunning] = useState(false);
  const [secondsLeft, setSecondsLeft] = useState(workMinutes * 60);

  useEffect(() => {
    if (!running) return;
    const id = window.setInterval(() => {
      setSecondsLeft((prev) => {
        if (prev <= 1) {
          setRunning(false);
          if (phase === 'focus') {
            onFocusComplete();
            setPhase('break');
            return breakMinutes * 60;
          } else {
            setPhase('focus');
            return workMinutes * 60;
          }
        }
        return prev - 1;
      });
    }, 1000);
    return () => window.clearInterval(id);
  }, [running, phase, workMinutes, breakMinutes, onFocusComplete]);

  const reset = (nextPhase: 'focus' | 'break' = phase) => {
    setRunning(false);
    setPhase(nextPhase);
    setSecondsLeft((nextPhase === 'focus' ? workMinutes : breakMinutes) * 60);
  };

  return (
    <div className="pomodoro-bar">
      <div className="flex-row">
        {phase === 'focus' ? (
          <Timer size={16} style={{ color: 'var(--accent)' }} />
        ) : (
          <Coffee size={16} style={{ color: 'var(--teal)' }} />
        )}
        <span style={{ fontSize: 12.5, fontWeight: 600, color: 'var(--text-secondary)' }}>
          {phase === 'focus' ? 'Focus Sprint' : 'Short Break'}
        </span>
        <span className="pomodoro-time">{formatTimestamp(secondsLeft)}</span>
      </div>
      <div className="flex-row">
        <button
          className="btn btn-secondary btn-sm"
          onClick={() => setRunning((r) => !r)}
        >
          {running ? <Pause size={13} /> : <Play size={13} />}
          {running ? 'Pause timer' : 'Start timer'}
        </button>
        <button
          className="btn-icon bordered"
          onClick={() => reset(phase)}
          aria-label="Reset timer"
          title="Reset timer"
        >
          <RotateCcw size={13} />
        </button>
        <button
          className="btn btn-ghost btn-sm"
          onClick={() => reset(phase === 'focus' ? 'break' : 'focus')}
        >
          {phase === 'focus' ? 'Break' : 'Focus'}
        </button>
      </div>
    </div>
  );
};
