import { useNavigate } from 'react-router-dom';
import { useTaxiMeter } from '../context/TaxiMeterContext.jsx';
import { formatTime } from '../lib/format.js';
import { Dialog } from './ui.jsx';

// A lezárt fuvar könyvelésének felajánlása, bármelyik oldalon áll is a sofőr
export default function RidePrompt() {
  const { ridePrompt, closeRidePrompt } = useTaxiMeter();
  const navigate = useNavigate();
  if (!ridePrompt) return null;

  const { amount, seconds, tariffName } = ridePrompt;

  const recordRide = () => {
    navigate('/trips', {
      state: {
        prefillTrip: {
          amount: amount.toFixed(2),
          notes: `Taxióra: ${formatTime(seconds)}${tariffName ? `, ${tariffName}` : ''}`,
        },
      },
    });
    closeRidePrompt();
  };

  return (
    <Dialog
      title="Rögzíted a fuvart?"
      actions={
        <>
          <button type="button" onClick={closeRidePrompt} className="btn btn-outline">
            Nem
          </button>
          <button type="button" onClick={recordRide} className="btn btn-primary" autoFocus>
            Igen, könyvelem
          </button>
        </>
      }
    >
      <p className="mt-2 text-muted">A taxióra lezárult. Szeretnéd most könyvelni ezt a fuvart?</p>
      <p className="figures mt-6 font-display text-3xl font-semibold">${amount.toFixed(2)}</p>
      <p className="figures mt-1 text-sm text-muted">
        {formatTime(seconds)}{tariffName ? ` · ${tariffName}` : ''}
      </p>
    </Dialog>
  );
}
