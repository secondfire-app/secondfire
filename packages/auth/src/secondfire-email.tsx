/** Embedded for self-hosted mail. Keep the name as live text when images are disabled. */
export function SecondfireEmailTheme() {
  if (process.env.KOALA_PILOT !== "1") return null;
  return (
    <style>{`@media (prefers-color-scheme: dark) {
      .email-card { background-color: #18191C !important; }
      .secondfire-symbol { background-color: #6571E1 !important; }
    }`}</style>
  );
}

export function SecondfireEmailMark() {
  if (process.env.KOALA_PILOT !== "1") return null;
  return (
    <img
      className="secondfire-symbol"
      alt=""
      width="32"
      height="32"
      style={{
        backgroundColor: "#4F5BD5",
        borderRadius: "7px",
        display: "inline-block",
        verticalAlign: "middle",
        marginInlineEnd: "10px",
      }}
      src="data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAEAAAABACAMAAACdt4HsAAABJlBMVEVMaXH////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////ryUYqAAAAYXRSTlMAxAsK7hTy4A2ZxRjWO4U6AgF7v4z5P4lI95bdqvTxByJVuez40WbrE5wtvumv/U1wJzDI7Ssx5LX8b51s6NCNSroDkG7cl+YS04ptThV9yax+BPZihCAFMiiADDM01+GR+JWiaQAAAAlwSFlzAAALEwAACxMBAJqcGAAAAa5JREFUWIXtlHdTgzAYh1NU2qq1RcCqra3W1tHt3nvvvef7/b+ER9hCSIA777zj9w8JyfO8b8gdCEWJ8j9ycxGOF+q9PaEEVYBwhjMIabiGcAahDuEMVcz7NTybw3VNAJUudv6+3xwv6wKoFFn5x4Ip6DN4ANYWMjUwBFn4JRhgELTBEFjrq4Jki8q/3BkCO68KvhIU/vYKAB6c/esC+KYILpWt8rmzvi5opjz5WRnvlVtOXhPAp9d1Fk+0zeW8g+eV0ycB4NVDcArEjOAbVATyApFPr1B4LIC5XQLPHRB5Xv10mR082ycIhqn8mjrNEQRxSv/CoTaP+xI0N/cW1frT4F+QS45NaauCeUJGQc6E7TybYOvYtmb2zyiQrAujE/lx8CeQiDCbIKu+mFltzLtdDFUgqfPBITeaQSBReKqgg8ITBSWrYLtM5KFEECRiFsEGmY8Rf6ycaAomiXy3x4+ZE+kCLx6pp8CCJd/9mz1gQZoPUF9JIgbveJDiA9RXwokN/HTrgV5fCSd+4CdKFwLxCHFt5Gpg5RF6e9IGtu/Acn5HUkedempB+ChR/io/CpBgnfyH90cAAAAASUVORK5CYII="
    />
  );
}
