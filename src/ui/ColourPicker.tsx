import type { Model } from '../model';
import { Choice, Setting } from './parts';
import { ofScheme, themeFor, useScheme, type Scheme, type Theme } from './themes';

/** Picks the colours. Tapping a set shows it at once, whichever was on screen before. */
export function ColourPicker({ model }: { model: Model }) {
  const s = model.settings;
  const shown = useScheme(s.theme);
  const pick = (theme: Theme) =>
    model.change({
      ...(theme.scheme === 'day' ? { dayTheme: theme.id } : { nightTheme: theme.id }),
      ...(theme.scheme === shown ? {} : { theme: theme.scheme }),
    });
  const row = (scheme: Scheme, title: string) => (
    <div className="theme-row" role="group" aria-label={title}>
      <h3>{title}</h3>
      <div>
        {ofScheme(scheme).map((theme) => (
          <Swatch key={theme.id} theme={theme} chosen={themeFor(scheme, s) === theme} inUse={scheme === shown} onPick={() => pick(theme)} />
        ))}
      </div>
    </div>
  );
  return (
    <section>
      <h2>Colours</h2>
      <Setting name="Show">
        <Choice label="Light or dark" value={s.theme} options={[['auto', 'Automatic'], ['day', 'Light'], ['night', 'Dark']]} onChange={(theme) => model.change({ theme })} />
      </Setting>
      {row('day', 'Light')}
      {row('night', 'Dark')}
      <p className="soft">Automatic follows the light or dark setting of this device, using your pick from each row. The sun and moon button at the top of every screen switches by hand.</p>
    </section>
  );
}

function Swatch({ theme, chosen, inUse, onPick }: { theme: Theme; chosen: boolean; inUse: boolean; onPick: () => void }) {
  const c = theme.colours;
  return (
    <button className="swatch" aria-pressed={chosen} data-in-use={(chosen && inUse) || undefined} style={{ background: `linear-gradient(172deg, ${c.ground} 48%, ${c.sheen} 49%, ${c.ground} 125%)`, color: c.ink, borderColor: c.trace }} onClick={onPick}>
      <span>{theme.name}</span>
    </button>
  );
}
