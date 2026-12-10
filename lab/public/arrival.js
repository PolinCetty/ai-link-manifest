// GENERATED from verifier/src/arrival.ts by lab/scripts/build.mjs. Do not edit.
/**
 * What a receiving page does when a data link arrives: save now, ask first, or
 * wait for a real press. The rule this encodes is that arriving is not
 * agreeing. Anybody can craft a link and mail scanners open them, so a page
 * changes something on its own only when it can show the person just asked for
 * exactly this, and asks in every other case.
 *
 * Pure and synchronous: the caller checks the grant (grant.ts) and reads the
 * rows (codec.ts, table.ts) first, then passes what it learned.
 */
                                             
                                            

                                                      

                        
                                                                                    
             
                                                                                 
                       
                                                           
               
                                                                        
                            
                                                 
              
                                                                                          
              
                                          
                   
                                                                                  
                        
                                                 
                    
                                                            
                    

                               
                                                                    
                 
                                                                                 
                           
                                                                                           
                         
                                                              
                    
                                
                    
                                                                     
                             
                                                                               
                                 
                                                                  
                         
 

                                  
                    
                  
 

/** Decide what to do with a link that just arrived. The first rule that applies wins. */
export function decideArrival(facts              )                  {
  if (facts.effect === 'none') return { mode: 'auto', why: 'read-only' };
  if (facts.machineOpenedChannel) return { mode: 'gate', why: 'machine-opened-channel' };
  if (facts.alreadySaved) return { mode: 'confirm', why: 'already-saved' };
  if (facts.effect === 'confirm') return { mode: 'confirm', why: 'effect-confirm' };
  if (facts.replacesUserData) return { mode: 'confirm', why: 'replaces-user-data' };
  if (!facts.hasOwner) return { mode: 'confirm', why: 'no-owner' };
  if (facts.cleanRows < 1) return { mode: 'confirm', why: 'nothing-clean' };
  if (facts.grant?.ok) return { mode: 'auto', why: 'granted' };
  if (facts.requireGrant === false) return { mode: 'auto', why: 'ungranted-allowed' };
  return { mode: 'confirm', why: 'no-grant' };
}
