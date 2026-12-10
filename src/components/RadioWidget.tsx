import React, {useEffect, useRef, useState} from 'react';
import {
  Radio,
  Play,
  Square,
  SkipForward,
  SkipBack,
  Disc,
  ExternalLink,
  Volume2,
  VolumeX,
  Tv,
} from 'lucide-react';
import {
  GameRadioEngine,
  RADIO_SOUNDTRACKS,
  type RadioTrack,
} from '../game/radioSystem';

interface RadioWidgetProps {
  radioEngine: GameRadioEngine;
}

export const RadioWidget: React.FC<RadioWidgetProps> = ({radioEngine}) => {
  const [isPlaying, setIsPlaying] = useState(false);
  const [currentTrack, setCurrentTrack] = useState<RadioTrack>(() =>
    radioEngine.getCurrentTrack()
  );
  const [expanded, setExpanded] = useState(false);
  const [showVideoPlayer, setShowVideoPlayer] = useState(true);
  const ytIframeRef = useRef<HTMLIFrameElement | null>(null);

  const postYTCommand = (func: string, args: any[] = []) => {
    if (ytIframeRef.current?.contentWindow) {
      try {
        ytIframeRef.current.contentWindow.postMessage(
          JSON.stringify({event: 'command', func, args}),
          '*'
        );
      } catch {
        // Ignore cross-origin postMessage errors
      }
    }
  };

  useEffect(() => {
    const timer = window.setInterval(() => {
      setIsPlaying(radioEngine.getIsPlaying());
      setCurrentTrack(radioEngine.getCurrentTrack());
    }, 300);
    return () => clearInterval(timer);
  }, [radioEngine]);

  const handleToggle = () => {
    const nextPlaying = !isPlaying;
    radioEngine.setPlaying(nextPlaying);
    setIsPlaying(nextPlaying);
    if (currentTrack.isYouTube) {
      if (nextPlaying) {
        postYTCommand('playVideo');
      } else {
        postYTCommand('pauseVideo');
      }
    }
  };

  const handleNext = () => {
    if (currentTrack.isYouTube && isPlaying) {
      // In YouTube playlist mode, can advance to next video in playlist
      postYTCommand('nextVideo');
    }
    const t = radioEngine.nextTrack();
    setCurrentTrack(t);
    if (t.isYouTube) {
      if (isPlaying) {
        postYTCommand('playVideo');
      }
    } else {
      postYTCommand('pauseVideo');
    }
  };

  const handlePrev = () => {
    if (currentTrack.isYouTube && isPlaying) {
      postYTCommand('previousVideo');
    }
    const t = radioEngine.prevTrack();
    setCurrentTrack(t);
    if (t.isYouTube) {
      if (isPlaying) {
        postYTCommand('playVideo');
      }
    } else {
      postYTCommand('pauseVideo');
    }
  };

  const handleSelectTrack = (idx: number) => {
    const target = RADIO_SOUNDTRACKS[idx];
    radioEngine.selectTrack(idx);
    setCurrentTrack(target);
    if (!isPlaying) {
      radioEngine.setPlaying(true);
      setIsPlaying(true);
    }
    if (target.isYouTube) {
      postYTCommand('playVideo');
    } else {
      postYTCommand('pauseVideo');
    }
  };

  return (
    <div className="pointer-events-auto fixed top-4 right-52 z-30 flex flex-col items-end">
      {/* Permanent YouTube Background Audio/Video Iframe (Kept loaded so audio stream never drops) */}
      <div
        className={`transition-all duration-200 overflow-hidden ${
          expanded && showVideoPlayer && currentTrack.isYouTube
            ? 'w-72 h-44 mb-2 rounded-xl border border-rose-500/50 bg-black shadow-2xl relative'
            : 'w-0 h-0 opacity-0 pointer-events-none absolute'
        }`}
      >
        <iframe
          ref={ytIframeRef}
          id="apex-youtube-player-iframe"
          title="Battle for BFDI Soundtrack Playlist"
          src="https://www.youtube-nocookie.com/embed/videoseries?list=OLAK5uy_mgOJ2Df_W1lmhUGvutHhIqtZKJHgQVCbg&enablejsapi=1&playsinline=1"
          allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture"
          className="w-full h-full border-0"
        />
      </div>

      {/* Compact In-Car Radio HUD Bar */}
      <div className="rounded-xl border border-slate-700/90 bg-slate-950/92 px-3.5 py-2 shadow-2xl flex items-center gap-3">
        <button
          type="button"
          onClick={handleToggle}
          aria-label="Toggle Radio"
          className={`p-2 rounded-lg border transition-colors cursor-pointer flex items-center justify-center ${
            isPlaying
              ? 'border-emerald-400 bg-emerald-500/20 text-emerald-300 shadow-[0_0_12px_rgba(16,185,129,0.35)] animate-pulse'
              : 'border-slate-700 bg-slate-900 text-slate-300 hover:text-white'
          }`}
        >
          {isPlaying ? (
            <Play className="w-4 h-4 fill-current" />
          ) : (
            <Square className="w-4 h-4 fill-current" />
          )}
        </button>

        <div
          className="cursor-pointer select-none max-w-[210px]"
          onClick={() => setExpanded((e) => !e)}
          title="Click to toggle playlist view"
        >
          <div className="text-[10px] font-mono-num font-bold text-sky-400 flex items-center gap-1.5 truncate">
            <Radio className="w-3 h-3 text-emerald-400 shrink-0" />
            <span>APEX FM · {isPlaying ? 'ON AIR' : 'MUTED'}</span>
            {isPlaying && (
              <span className="flex items-end gap-0.5 h-2.5 ml-0.5">
                <span className="w-0.5 bg-emerald-400 rounded-full animate-bounce [animation-delay:-0.3s] h-2.5" />
                <span className="w-0.5 bg-emerald-400 rounded-full animate-bounce [animation-delay:-0.15s] h-1.5" />
                <span className="w-0.5 bg-emerald-400 rounded-full animate-bounce h-2" />
              </span>
            )}
          </div>
          <div className="text-xs font-bold text-slate-100 truncate mt-0.5 flex items-center gap-1.5">
            <span className="truncate">{currentTrack.title}</span>
            {currentTrack.isYouTube && (
              <span className="text-[9px] font-mono-num px-1 py-0.2 rounded bg-rose-500/20 text-rose-300 border border-rose-500/30 shrink-0">
                YT
              </span>
            )}
          </div>
        </div>

        <div className="flex items-center gap-1">
          <button
            type="button"
            onClick={handlePrev}
            title="Previous Track"
            className="p-1.5 rounded-lg border border-slate-800 bg-slate-900 hover:bg-slate-800 text-slate-300 transition-colors cursor-pointer"
          >
            <SkipBack className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            onClick={handleNext}
            title="Next Track"
            className="p-1.5 rounded-lg border border-slate-800 bg-slate-900 hover:bg-slate-800 text-slate-300 transition-colors cursor-pointer"
          >
            <SkipForward className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>

      {/* Expanded Playlist Drawer */}
      {expanded && (
        <div className="mt-2 w-80 rounded-xl border border-slate-700 bg-slate-950/95 p-3.5 shadow-2xl space-y-2.5">
          <div className="text-[11px] font-bold text-slate-400 uppercase tracking-wider flex items-center justify-between border-b border-slate-800 pb-2">
            <div className="flex items-center gap-1.5">
              <span>Soundtracks (6)</span>
              <span className="text-emerald-400 font-mono-num">FM 104.2</span>
            </div>
            {currentTrack.isYouTube && (
              <button
                type="button"
                onClick={() => setShowVideoPlayer((p) => !p)}
                className="text-[10px] text-sky-400 hover:text-sky-300 flex items-center gap-1 cursor-pointer"
              >
                <Tv className="w-3 h-3" />
                <span>{showVideoPlayer ? 'Hide Player' : 'Show Player'}</span>
              </button>
            )}
          </div>

          <div className="space-y-1.5 max-h-60 overflow-y-auto pr-1">
            {RADIO_SOUNDTRACKS.map((track, idx) => {
              const isCurrent = track.id === currentTrack.id;
              return (
                <div
                  key={track.id}
                  onClick={() => handleSelectTrack(idx)}
                  className={`px-2.5 py-2 rounded-lg text-xs cursor-pointer transition-colors flex items-center justify-between ${
                    isCurrent
                      ? 'bg-sky-500/20 border border-sky-400/50 text-sky-200 font-bold'
                      : 'hover:bg-slate-900 text-slate-300 border border-transparent'
                  }`}
                >
                  <div className="min-w-0 flex-1 truncate">
                    <div className="truncate flex items-center gap-1.5">
                      <Disc
                        className={`w-3.5 h-3.5 shrink-0 ${
                          isCurrent && isPlaying
                            ? 'animate-spin text-emerald-400'
                            : 'text-slate-500'
                        }`}
                      />
                      <span className="truncate">
                        {idx + 1}. {track.title}
                      </span>
                    </div>
                    <div className="text-[10px] text-slate-400 truncate pl-5">
                      {track.artist}
                    </div>
                  </div>
                  {track.isYouTube ? (
                    <span className="text-[9px] font-mono-num px-1.5 py-0.5 rounded bg-rose-500/25 text-rose-300 border border-rose-500/40 shrink-0 ml-1.5">
                      YouTube Playlist
                    </span>
                  ) : (
                    <span className="text-[9px] font-mono-num px-1.5 py-0.5 rounded bg-slate-800 text-slate-400 shrink-0 ml-1.5">
                      Synth
                    </span>
                  )}
                </div>
              );
            })}
          </div>

          {/* YouTube Playlist External Link */}
          {currentTrack.isYouTube && (
            <div className="pt-2 border-t border-slate-800/80 flex items-center justify-between text-[10px]">
              <span className="text-slate-400 truncate max-w-[170px]">
                BFDI Soundtrack Playlist
              </span>
              <a
                href="https://youtube.com/playlist?list=OLAK5uy_mgOJ2Df_W1lmhUGvutHhIqtZKJHgQVCbg&si=k4cvKGWmkafhjCp6"
                target="_blank"
                rel="noopener noreferrer"
                className="text-rose-400 hover:text-rose-300 font-semibold flex items-center gap-1"
              >
                <span>Open in YouTube</span>
                <ExternalLink className="w-3 h-3" />
              </a>
            </div>
          )}
        </div>
      )}
    </div>
  );
};
