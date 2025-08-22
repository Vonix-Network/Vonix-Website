import React from 'react'
import { makeResponsive } from './Responsive'
import SocialFeed from './SocialFeed'
import SocialGroups from './SocialGroups'
import SocialGroupPage from './SocialGroupPage'
import SocialGroupCreate from './SocialGroupCreate'
import SocialGroupAdmin from './SocialGroupAdmin'
import SocialFriends from './SocialFriends'
import SocialProfile from './SocialProfile'

function wrapDesktop(Comp){
  return function DesktopWrapped(props){
    return (
      <div className="social-desktop">
        <Comp {...props} />
      </div>
    )
  }
}
function wrapMobile(Comp){
  return function MobileWrapped(props){
    return (
      <div className="social-mobile">
        <Comp {...props} />
      </div>
    )
  }
}

export const SocialFeedResponsive = makeResponsive(wrapDesktop(SocialFeed), wrapMobile(SocialFeed))
export const SocialGroupsResponsive = makeResponsive(wrapDesktop(SocialGroups), wrapMobile(SocialGroups))
export const SocialGroupPageResponsive = makeResponsive(wrapDesktop(SocialGroupPage), wrapMobile(SocialGroupPage))
export const SocialGroupCreateResponsive = makeResponsive(wrapDesktop(SocialGroupCreate), wrapMobile(SocialGroupCreate))
export const SocialGroupAdminResponsive = makeResponsive(wrapDesktop(SocialGroupAdmin), wrapMobile(SocialGroupAdmin))
export const SocialFriendsResponsive = makeResponsive(wrapDesktop(SocialFriends), wrapMobile(SocialFriends))
export const SocialProfileResponsive = makeResponsive(wrapDesktop(SocialProfile), wrapMobile(SocialProfile))
