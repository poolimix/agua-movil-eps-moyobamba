import React, { useEffect, useState } from 'react';
import './AguaTrackPreloader.css';

interface AguaTrackPreloaderProps {
  onComplete?: () => void;
  minDurationMs?: number;
}

export const AguaTrackPreloader: React.FC<AguaTrackPreloaderProps> = ({
  onComplete,
  minDurationMs = 1350,
}) => {
  const [progress, setProgress] = useState(0);
  const [isClosing, setIsClosing] = useState(false);
  const [hidden, setHidden] = useState(false);

  useEffect(() => {
    const startTime = Date.now();
    const interval = setInterval(() => {
      const elapsed = Date.now() - startTime;
      const rawPct = Math.min(100, Math.floor((elapsed / minDurationMs) * 100));
      setProgress(rawPct);

      if (rawPct >= 100) {
        clearInterval(interval);
        setTimeout(() => {
          setIsClosing(true);
          setTimeout(() => {
            setHidden(true);
            if (onComplete) onComplete();
          }, 420);
        }, 180);
      }
    }, 20);

    return () => clearInterval(interval);
  }, [minDurationMs, onComplete]);

  if (hidden) return null;

  return (
    <div className={`aguatrack-preloader-overlay ${isClosing ? 'preloader-fade-out' : ''}`}>
      <div className="preloader-minimal-box">
        <div className="preloader-logo-wrap">
          <img
            src="/aguatrack-icon.png"
            alt="AguaTrack"
            className="preloader-logo-img"
          />
        </div>

        <h1 className="preloader-minimal-title">
          <span className="title-agua">Agua</span>
          <span className="title-track">Track</span>
        </h1>

        {/* Barra minimalista con efecto líquido de llenado de agua */}
        <div className="water-bar-track" aria-label="Cargando">
          <div className="water-bar-fill" style={{ width: `${progress}%` }}>
            <div className="water-wave-layer wave-back" />
            <div className="water-wave-layer wave-front" />
            <div className="water-shimmer" />
          </div>
        </div>
      </div>
    </div>
  );
};

export default AguaTrackPreloader;
