// cheerio-select 2 and css-select 5 expect the domhandler guards re-exported by
// domutils 3. Keep those exports while using the patched traversal code in v4.
export * from 'domutils-current';
export { isTag, isCDATA, isText, isComment, isDocument, hasChildren } from 'domhandler';
