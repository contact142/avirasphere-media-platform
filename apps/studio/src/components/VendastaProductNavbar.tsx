import { useEffect } from "react";
import type { StudioNavigation } from "../data/mediaApi";

const SCRIPT_ID = "vendasta-product-navbar-script";
const NAVBAR_ID = "product-navigation-bar-container";

export interface VendastaProductNavbarProps {
  readonly navigation?: StudioNavigation;
}

export function VendastaProductNavbar({ navigation }: VendastaProductNavbarProps) {
  useEffect(() => {
    if (!navigation) return;

    document.getElementById(SCRIPT_ID)?.remove();
    document.getElementById(NAVBAR_ID)?.remove();

    const script = document.createElement("script");
    script.id = SCRIPT_ID;
    script.src = "https://www.cdnstyles.com/static/product_navbar/v1/product_navbar.js";
    script.dataset.url = navigation.dataUrl;
    script.dataset.accountId = navigation.accountId;
    script.dataset.appId = navigation.appId;
    script.setAttribute("target-element-class", "studio-product-root");
    document.body.appendChild(script);

    return () => {
      script.remove();
      document.getElementById(NAVBAR_ID)?.remove();
    };
  }, [navigation?.accountId, navigation?.appId, navigation?.dataUrl]);

  return null;
}
