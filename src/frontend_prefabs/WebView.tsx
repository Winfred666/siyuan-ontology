import { defineComponent } from "@openuidev/react-lang";
import { z } from "zod/v4";
import { useContext } from "react";
import { OpenUIEnvironment } from "../frontend_core/fcomponent/openui-environment";
export default defineComponent({ name: "WebView", description: "Embedded HTTP page", props: z.object({ url: z.string() }),
    component: ({ props }) => {
        const environment = useContext(OpenUIEnvironment)!;
        return <div className="okf-openui-webview"><environment.WebPortal url={props.url} interactive={environment.interactive} /></div>;
    } });
