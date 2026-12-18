import React, { useRef, useLayoutEffect } from 'react';

const AutoResizeTextarea = ({ value, onChange, className, placeholder, rows = 1, ...props }: React.TextareaHTMLAttributes<HTMLTextAreaElement>) => {
  const textareaRef = useRef<HTMLTextAreaElement>(null);

  const resize = (target: HTMLTextAreaElement) => {
    const prevMinHeight = target.style.minHeight;
    // scrollHeight leaves out the borders, but the fields are border-box, so add them back;
    // without this the box is 2px short and the browser draws a scrollbar on one line of text.
    const style = window.getComputedStyle(target);
    const borders = parseFloat(style.borderTopWidth) + parseFloat(style.borderBottomWidth);
    target.style.minHeight = '0px';
    target.style.height = '0px';
    target.style.height = `${target.scrollHeight + borders}px`;
    target.style.minHeight = prevMinHeight;
    // Only scroll when a max-height actually cuts the text off.
    target.style.overflowY = target.scrollHeight > target.clientHeight ? 'auto' : 'hidden';
  };

  useLayoutEffect(() => {
    if (textareaRef.current) {
      resize(textareaRef.current);
    }
  }, [value]);

  return (
    <textarea
      ref={textareaRef}
      value={value}
      onChange={(e) => {
        if (onChange) onChange(e);
        resize(e.target);
      }}
      className={className}
      placeholder={placeholder}
      rows={rows}
      {...props}
    />
  );
};

export default AutoResizeTextarea;
