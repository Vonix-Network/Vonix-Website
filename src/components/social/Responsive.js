import React from 'react'
import useIsMobile from './useIsMobile'

export function makeResponsive(DesktopComponent, MobileComponent) {
  return function Responsive(props) {
    const isMobile = useIsMobile(800)
    if (isMobile && MobileComponent) return React.createElement(MobileComponent, { ...props })
    return React.createElement(DesktopComponent, { ...props })
  }
}
