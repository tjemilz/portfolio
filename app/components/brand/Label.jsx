/**
 * Small spaced capitals ("COLLECTIONS"): section labels, metadata, navigation.
 */
export default function Label({ as: Tag = 'span', className = '', children }) {
  return <Tag className={`label-caps text-graphite ${className}`}>{children}</Tag>;
}
