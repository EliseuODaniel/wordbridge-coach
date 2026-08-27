import AppBrand from './AppBrand';
import ModePicker from './ModePicker';
import type { TrainingMode } from './trainingModes';


interface SessionHeaderProps {
  activeMode: TrainingMode;
  title: string;
  description: string;
  onModeChange?: (mode: TrainingMode) => void;
  onExit?: () => void;
  actions?: React.ReactNode;
}


const SessionHeader = ({
  activeMode,
  title,
  description,
  onModeChange,
  onExit,
  actions,
}: SessionHeaderProps) => (
  <header className="sticky top-0 z-30 border-b border-white/[0.07] bg-gray-900/80 backdrop-blur-2xl">
    <div className="adaptive-frame flex flex-wrap items-center gap-3 py-3 lg:flex-nowrap">
      <AppBrand compact className="mr-auto" onClick={onExit} />
      <div className="order-3 min-w-0 basis-full lg:order-none lg:mr-auto lg:basis-auto">
        <h1 className="truncate text-base font-semibold tracking-[-0.02em] text-white">{title}</h1>
        <p className="hidden truncate text-xs text-gray-400 min-[1800px]:block">{description}</p>
      </div>
      {onModeChange && (
        <div className="order-4 w-full overflow-x-auto lg:order-none lg:w-auto">
          <ModePicker selectedMode={activeMode} onModeSelect={onModeChange} compact />
        </div>
      )}
      <div className="ml-auto flex items-center gap-2 lg:ml-0">
        {actions}
        {onExit && (
          <button type="button" onClick={onExit} className="btn btn-secondary min-h-10 gap-1.5 px-3 text-xs">
            <svg viewBox="0 0 20 20" className="size-3.5" fill="none" stroke="currentColor" strokeWidth="1.6" aria-hidden="true">
              <path strokeLinecap="round" strokeLinejoin="round" d="M11 14 7 10l4-4M7 10h8" />
            </svg>
            Trocar de perfil
          </button>
        )}
      </div>
    </div>
  </header>
);


export default SessionHeader;
