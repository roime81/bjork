import "./style.css";
export const metadata = {
  title: "Björk · API & MCP marketplace",
  description: "Discover, test and publish APIs and MCP servers.",
};
export default function Layout({ children }) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
