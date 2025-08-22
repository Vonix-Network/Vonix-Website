import MessengerDesktop from './Messenger';
import MessengerMobile from './MessengerMobile';
import useIsMobile from './useIsMobile';

export default function MessengerResponsive() {
  const isMobile = useIsMobile();
  return isMobile ? <MessengerMobile /> : <MessengerDesktop />;
}
