import { Component, type ReactNode } from 'react';
import { useLauncher } from '../launcher';
import { messageOf } from '../obd/elm';

/** Shown instead of an empty screen if drawing the app fails. Records are saved separately, so they are safe. */
export class Fallback extends Component<{ children: ReactNode }, { problem: string | null }> {
  state = { problem: null as string | null };

  static getDerivedStateFromError(error: unknown) {
    return { problem: messageOf(error) || 'Unknown problem' };
  }

  render() {
    if (this.state.problem === null) return this.props.children;
    return (
      <div className="empty" role="alert">
        <h2>Something went wrong</h2>
        <p>Your records are saved. Open the app again to carry on.</p>
        <div className="actions">
          <button className="primary" onClick={() => location.reload()}>
            Open again
          </button>
          <WayOut />
        </div>
        <p className="soft">{this.state.problem}</p>
      </div>
    );
  }
}

/** As Android's home screen, a page that keeps failing would lock the owner out of the device. */
function WayOut() {
  const launcher = useLauncher();
  if (!launcher.state?.isHome) return null;
  return (
    <button className="secondary" onClick={() => void launcher.leaveHome()}>
      Use the old home screen
    </button>
  );
}
